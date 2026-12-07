export const PLUGIN_ID = "kimicode-plus.pet";
export const COMMAND_OPEN = "kimicode-plus.pet.open";
export const COMMAND_TOGGLE = "kimicode-plus.pet.toggle";
export const COCKPIT_COMMAND_OPEN = "kimicode-plus.cockpit.open";

export const BLOB_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const BLOB_MAX_PLUGIN_BYTES = 32 * 1024 * 1024;
export const BLOB_MAX_COUNT = 256;
export const BLOB_IMPORT_ZIP_MAX_BYTES = 16 * 1024 * 1024;
export const BLOB_IMPORT_ZIP_MAX_FILES = 64;

export const PET_SIZES = Object.freeze({
  sm: 48,
  md: 64,
  lg: 84,
});

export const CODEX_9_ROWS = Object.freeze([
  "idle",
  "run-right",
  "run-left",
  "wave",
  "jump",
  "fail",
  "wait",
  "work",
  "review",
]);

export const CODEX_11_ROWS = Object.freeze([
  ...CODEX_9_ROWS,
  "look-a",
  "look-b",
]);

export const CODEX_ACTIVE_FRAMES = Object.freeze({
  0: 6,
  1: 8,
  2: 8,
  3: 4,
  4: 5,
  5: 8,
  6: 6,
  7: 6,
  8: 6,
});

const ACTION_LABELS = Object.freeze({
  idle: "待机",
  walk: "行走",
  run: "快跑",
  work: "思考工作",
  approve: "等待审批",
  sleep: "打盹休息",
  happy: "开心互动",
  error: "异常提醒",
  drag: "拖拽中",
  greet: "打招呼",
  celebrate: "庆祝",
  "run-right": "向右跑",
  "run-left": "向左跑",
  wave: "挥手",
  jump: "跳跃",
  fail: "失败反应",
  wait: "等待",
  review: "回顾",
  "look-a": "注视（0–157.5°）",
  "look-b": "注视（180–337.5°）",
});

const ACTION_ALIASES = Object.freeze({
  idle: ["idle", "stand", "rest", "default"],
  walk: ["walk", "run-right", "run", "patrol", "move", "stroll", "running"],
  run: ["run", "run-right", "dash", "sprint", "walk"],
  work: ["work", "working", "think", "thinking", "coding", "focus", "busy"],
  approve: ["approve", "waiting", "wait", "alert", "attention", "pending", "approval", "notify", "warn"],
  sleep: ["sleep", "nap", "zzz", "doze", "snooze"],
  happy: ["happy", "joy", "jump", "jumping", "love", "interact", "pet", "smile"],
  error: ["error", "fail", "failed", "shock", "panic", "crash"],
  drag: ["drag", "grab", "lift", "carry", "hold"],
  greet: ["greet", "wave", "waving", "hello", "hi", "wake"],
  celebrate: ["celebrate", "cheer", "win", "jump", "jumping", "happy"],
});

// Codex 图集动作行映射（0–8 与 9/11 行规范一致；行 1/2 按朝向选择，行 9–10 为注视姿势）。
// 图集没有打盹/拖拽专属行，回退到最接近的静态行为（待机），绝不借用挥手等其他状态。
const ACTION_ROW_HINTS = Object.freeze({
  idle: 0,
  sleep: 0,
  drag: 0,
  walk: -1,
  run: -1,
  greet: 3,
  happy: 4,
  celebrate: 4,
  error: 5,
  approve: 6,
  work: 7,
});

const DEFAULT_SETTINGS = Object.freeze({
  visible: true,
  size: "md",
  dockToEdge: true,
  linkSessions: true,
  patrolEnabled: true,
});

const STORAGE_KEYS = Object.freeze({
  visible: "visible",
  size: "size",
  dockToEdge: "dockToEdge",
  linkSessions: "linkSessions",
  patrolEnabled: "patrolEnabled",
  position: "pet.position",
  activeSource: "pet.activeSource",
  sheetConfigs: "pet.sheetConfigs",
  motionMode: "pet.motionMode",
});

const IMAGE_EXT_TO_MIME = Object.freeze({
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
});

const ALLOWED_IMAGE_MIMES = new Set(Object.values(IMAGE_EXT_TO_MIME));

const SMILE_ICON_PATH = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2M9 9.5h.01M15 9.5h.01";
const UPLOAD_ICON_PATH = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12";
const EYE_ICON_PATH = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
const EYE_OFF_ICON_PATH = "M17.94 17.94A10.94 10.94 0 0 1 12 19C5.6 19 2 12 2 12a21.8 21.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a21.8 21.8 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22";
const TRASH_ICON_PATH = "M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z";
const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
const SPARKLE_ICON_PATH = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Zm7 12 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z";
const ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";

const VIEW_CACHE_TTL_MS = 15000;
const MAX_VIEW_CANDIDATES = 6;
const EDGE_MARGIN = 12;

const MAX_SHEET_DIMENSION = 4096;
const MAX_SHEET_PIXELS = 16_777_216;
const DECODED_SHEET_CACHE_LIMIT = 2;
const THUMB_CACHE_LIMIT = 24;
const THUMB_MAX_SIZE = 96;

const ACTIVE_SESSION_STATES = new Set([
  "running",
  "streaming",
  "thinking",
  "working",
  "busy",
  "tool_busy",
  "tool_running",
  "executing",
  "compacting",
  "in_progress",
]);

const SESSION_PHASES = new Set(["running", "awaiting_approval", "background", "error", "idle"]);

const ERROR_SESSION_STATES = new Set([
  "error",
  "failed",
  "failure",
  "recovering",
  "crashed",
  "disconnected",
  "rate_limited",
  "timeout",
  "timed_out",
  "stalled",
]);

const WAITING_APPROVAL_STATES = new Set([
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "pending_approval",
  "waiting_interaction",
  "needs_approval",
]);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampInt(value, min, max, fallback) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n), min, max);
}

function firstNonEmptyString(...values) {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fileExtension(name) {
  const clean = String(name || "").trim().toLowerCase();
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx) : "";
}

function baseName(name) {
  const clean = String(name || "").trim();
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function dirName(name) {
  const clean = String(name || "").trim();
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(0, idx) : "";
}

function sanitizeBlobFileName(rawName, prefix = "pet-sheet/") {
  const base = baseName(String(rawName || "").replace(/\\/g, "/"))
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\.\.+/g, ".")
    .trim();
  const safeBase = base && base !== "." && base !== ".." ? base : `sprite-${Date.now()}.png`;
  const combined = `${prefix}${safeBase}`;
  return combined.length <= 180 ? combined : combined.slice(0, 180);
}

function isImageBlob(meta) {
  if (!meta || typeof meta !== "object") return false;
  const ct = String(meta.contentType || "").toLowerCase().split(";")[0].trim();
  if (ALLOWED_IMAGE_MIMES.has(ct)) return true;
  return Boolean(IMAGE_EXT_TO_MIME[fileExtension(meta.name)]);
}

function isMetaJsonBlob(meta) {
  if (!meta || typeof meta !== "object") return false;
  const name = baseName(meta.name).toLowerCase();
  const ct = String(meta.contentType || "").toLowerCase().split(";")[0].trim();
  return name.endsWith(".json") || ct === "application/json";
}

function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function base64ToBytes(base64) {
  const clean = String(base64 || "").replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function normalizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  const size = input.size === "sm" || input.size === "lg" || input.size === "md"
    ? input.size
    : DEFAULT_SETTINGS.size;
  return {
    visible: input.visible === undefined ? DEFAULT_SETTINGS.visible : Boolean(input.visible),
    size,
    dockToEdge: input.dockToEdge === undefined ? DEFAULT_SETTINGS.dockToEdge : Boolean(input.dockToEdge),
    linkSessions: input.linkSessions === undefined ? DEFAULT_SETTINGS.linkSessions : Boolean(input.linkSessions),
    patrolEnabled: input.patrolEnabled === undefined ? DEFAULT_SETTINGS.patrolEnabled : Boolean(input.patrolEnabled),
  };
}

export function parseMetaJson(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out = {};
    if (typeof parsed.name === "string" && parsed.name.trim()) {
      out.name = parsed.name.trim().slice(0, 64);
    }
    const specRaw = firstNonEmptyString(parsed.spec, parsed.format, parsed.layout).toLowerCase();
    if (specRaw === "codex-9" || specRaw === "codex9" || specRaw === "9") {
      out.spec = "codex-9";
      out.rows = 9;
    } else if (specRaw === "codex-11" || specRaw === "codex11" || specRaw === "11") {
      out.spec = "codex-11";
      out.rows = 11;
    } else if (specRaw === "custom") {
      out.spec = "custom";
    }
    if (Number.isFinite(Number(parsed.rows)) && Number(parsed.rows) >= 1) {
      out.rows = clampInt(parsed.rows, 1, 24, 9);
      if (!out.spec) {
        out.spec = out.rows === 11 ? "codex-11" : (out.rows === 9 ? "codex-9" : "custom");
      }
    }
    if (Number.isFinite(Number(parsed.cols ?? parsed.columns ?? parsed.framesPerRow)) && Number(parsed.cols ?? parsed.columns ?? parsed.framesPerRow) >= 1) {
      out.cols = clampInt(parsed.cols ?? parsed.columns ?? parsed.framesPerRow, 1, 32, 4);
    }
    if (Number.isFinite(Number(parsed.fps ?? parsed.frameRate)) && Number(parsed.fps ?? parsed.frameRate) >= 1) {
      out.fps = clampInt(parsed.fps ?? parsed.frameRate, 1, 24, 8);
    }
    if (typeof parsed.image === "string" && parsed.image.trim()) {
      out.image = parsed.image.trim();
    } else if (typeof parsed.sheet === "string" && parsed.sheet.trim()) {
      out.image = parsed.sheet.trim();
    } else if (typeof parsed.file === "string" && parsed.file.trim()) {
      out.image = parsed.file.trim();
    }
    const rawMap = parsed.rowMap || parsed.rowsMap || parsed.animations;
    if (rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)) {
      const cleanMap = {};
      for (const [k, v] of Object.entries(rawMap)) {
        const key = String(k || "").trim().toLowerCase();
        if (!key) continue;
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
          cleanMap[key] = Math.floor(v);
        } else if (v && typeof v === "object" && Number.isFinite(Number(v.row))) {
          cleanMap[key] = Math.max(0, Math.floor(Number(v.row)));
        }
      }
      if (Object.keys(cleanMap).length > 0) out.rowMap = cleanMap;
    }
    return out;
  } catch {
    return null;
  }
}

export const CODEX_STANDARD_COLS = 8;
export const CODEX_TILE_RATIO_MIN = 0.8;
export const CODEX_TILE_RATIO_MAX = 1.25;

export function detectStandardCodexLayout(naturalWidth, naturalHeight) {
  const w = Math.max(1, Number(naturalWidth) || 1);
  const h = Math.max(1, Number(naturalHeight) || 1);
  const tileW = w / CODEX_STANDARD_COLS;
  if (!Number.isInteger(tileW) || tileW < 8) return null;
  let best = null;
  for (const rows of [9, 11]) {
    const tileH = h / rows;
    if (!Number.isInteger(tileH) || tileH < 8) continue;
    const ratio = tileW / tileH;
    if (ratio < CODEX_TILE_RATIO_MIN || ratio > CODEX_TILE_RATIO_MAX) continue;
    const score = Math.abs(ratio - 1);
    if (!best || score < best.score) {
      best = { rows, cols: CODEX_STANDARD_COLS, tileW, tileH, ratio, score };
    }
  }
  return best;
}

function inferColsForRows(w, h, rows) {
  const tileH = h / rows;
  if (tileH < 4) return 1;
  return clampInt(Math.round(w / tileH), 1, 32, 1);
}

export function inferSpriteGrid(naturalWidth, naturalHeight, hint = null) {
  const w = Math.max(1, Number(naturalWidth) || 1);
  const h = Math.max(1, Number(naturalHeight) || 1);
  const meta = hint && typeof hint === "object" ? hint : {};
  const standard = detectStandardCodexLayout(w, h);

  let spec = meta.spec === "codex-9" || meta.spec === "codex-11" || meta.spec === "custom"
    ? meta.spec
    : "auto";
  let rows = Number.isFinite(Number(meta.rows)) && Number(meta.rows) >= 1
    ? clampInt(meta.rows, 1, 24, 9)
    : 0;

  if (spec === "codex-9") {
    rows = 9;
  } else if (spec === "codex-11") {
    rows = 11;
  } else if (spec === "custom" && rows > 0) {
    // keep explicit custom rows
  } else if (standard) {
    spec = standard.rows === 9 ? "codex-9" : "codex-11";
    rows = standard.rows;
  } else if (h < 36) {
    spec = "custom";
    rows = 1;
  } else {
    const scoreRows = r => {
      const cellH = h / r;
      if (cellH < 4) return Number.POSITIVE_INFINITY;
      const rawCols = w / cellH;
      const rounded = Math.max(1, Math.round(rawCols));
      const aspectErr = Math.abs(rawCols - rounded) / rounded;
      const exactDivBonus = (h % r === 0) ? 0 : 0.06;
      const multiFramePenalty = rounded < 2 ? 0.15 : 0;
      return aspectErr + exactDivBonus + multiFramePenalty;
    };
    const s9 = scoreRows(9);
    const s11 = scoreRows(11);
    if (s11 + 0.015 < s9) {
      spec = "codex-11";
      rows = 11;
    } else {
      spec = "codex-9";
      rows = 9;
    }
  }

  let cols;
  const metaCols = Number.isFinite(Number(meta.cols)) && Number(meta.cols) >= 1
    ? clampInt(meta.cols, 1, 32, 1)
    : 0;
  if (spec === "codex-9" || spec === "codex-11") {
    if (metaCols > 0) {
      cols = metaCols;
    } else {
      const standardMatchesSpec = Boolean(
        standard
        && ((spec === "codex-9" && standard.rows === 9) || (spec === "codex-11" && standard.rows === 11)),
      );
      cols = standardMatchesSpec ? standard.cols : inferColsForRows(w, h, rows);
    }
  } else if (metaCols > 0) {
    cols = metaCols;
  } else {
    cols = inferColsForRows(w, h, rows);
  }
  const fps = clampInt(meta.fps, 1, 24, 8);

  return {
    spec: spec === "auto" ? (rows === 11 ? "codex-11" : "codex-9") : spec,
    rows,
    cols,
    fps,
    rowMap: meta.rowMap && typeof meta.rowMap === "object" ? meta.rowMap : null,
    name: typeof meta.name === "string" ? meta.name : "",
  };
}

// 旧版本曾把标准 Codex 11 行精灵图误判存成 9 行默认规格。若已保存规格是默认
// 推断的 codex-9 且未由用户显式锁定自定义列数，而图集实际像素尺寸精确匹配
// 标准 11 行布局（整除 11×8 且单帧比例在 Codex 容差内），自动修正为 11 行
// 规格；尺寸未知或无法精确匹配时保持原规格不变。
export function normalizeLegacySheetSpec(savedSpec, savedCols, naturalWidth, naturalHeight) {
  if (savedSpec !== "codex-9") return null;
  const savedColsNum = Number(savedCols);
  if (Number.isFinite(savedColsNum) && savedColsNum >= 1 && savedColsNum !== CODEX_STANDARD_COLS) return null;
  const w = Math.max(0, Number(naturalWidth) || 0);
  const h = Math.max(0, Number(naturalHeight) || 0);
  if (w <= 0 || h <= 0) return null;
  const tileW = w / CODEX_STANDARD_COLS;
  const tileH = h / 11;
  if (!Number.isInteger(tileW) || tileW < 8 || !Number.isInteger(tileH) || tileH < 8) return null;
  const ratio = tileW / tileH;
  if (ratio < CODEX_TILE_RATIO_MIN || ratio > CODEX_TILE_RATIO_MAX) return null;
  return { spec: "codex-11", rows: 11, cols: CODEX_STANDARD_COLS };
}

export function resolveActionRow(action, config, facing = 1) {
  const rows = clampInt(config?.rows, 1, 24, 9);
  const spec = config?.spec || (rows === 11 ? "codex-11" : "codex-9");
  const normalizedAction = String(action || "idle").toLowerCase();
  const isCodexLayout = spec === "codex-9" || spec === "codex-11";
  const facingVal = Number(facing) < 0 ? -1 : 1;

  if (config?.rowMap && typeof config.rowMap === "object") {
    const aliases = ACTION_ALIASES[normalizedAction] || [normalizedAction];
    for (const alias of aliases) {
      if (Number.isFinite(config.rowMap[alias])) {
        return clamp(Math.floor(config.rowMap[alias]), 0, rows - 1);
      }
    }
  }

  if (!isCodexLayout) {
    return clamp(Math.max(0, ACTION_ROW_HINTS[normalizedAction] ?? 0), 0, rows - 1);
  }

  const layout = spec === "codex-11" ? CODEX_11_ROWS : CODEX_9_ROWS;
  let idx = layout.indexOf(normalizedAction);
  if (idx >= 0) {
    if (spec === "codex-9" && idx >= 9) idx = 0;
    return clamp(idx, 0, rows - 1);
  }

  const hint = ACTION_ROW_HINTS[normalizedAction];
  if (hint !== undefined && hint >= 0 && hint < rows) return hint;
  if (hint === -1) {
    const facingRow = facingVal < 0 ? "run-left" : "run-right";
    const facingIdx = layout.indexOf(facingRow);
    if (facingIdx >= 0) return clamp(facingIdx, 0, rows - 1);
  }
  return 0;
}

export function resolveActionFrameCount(action, config, facing = 1) {
  const rows = clampInt(config?.rows, 1, 24, 9);
  const spec = config?.spec || (rows === 11 ? "codex-11" : "codex-9");
  if (spec !== "codex-9" && spec !== "codex-11") {
    return Number.isFinite(Number(config?.cols)) ? clampInt(config.cols, 1, 32, 1) : 0;
  }
  const row = resolveActionRow(action, config, facing);
  const declared = CODEX_ACTIVE_FRAMES[row];
  if (!Number.isFinite(declared)) return 0;
  return Math.min(declared, clampInt(config?.cols, 1, 32, CODEX_STANDARD_COLS));
}

/* -------------------------------------------------------------------------- */
/* Built-in 20x20 Pixel Companion Renderer (Zero External Dependencies)       */
/* -------------------------------------------------------------------------- */

const BUILTIN_PALETTE_BASE = Object.freeze({
  K: "#1e293b", // crisp outline / faceplate
  W: "#f8fafc", // snow-cream body
  S: "#cbd5e1", // soft cool shading
  E: "#fb7185", // inner ear / blush
  C: "#1783ff", // Kimi signature blue scarf
  D: "#0f5ec4", // scarf shadow
  T: "#94a3b8", // tail tip / accent
  G: "#e2e8f0", // belly highlight
});

const ACTION_EYE_COLORS = Object.freeze({
  idle: "#38bdf8",
  walk: "#38bdf8",
  run: "#38bdf8",
  "run-right": "#38bdf8",
  "run-left": "#38bdf8",
  work: "#22d3ee",
  review: "#34d399",
  approve: "#f59e0b",
  wait: "#f59e0b",
  error: "#fb7185",
  fail: "#fb7185",
  sleep: "#818cf8",
  happy: "#34d399",
  jump: "#34d399",
  celebrate: "#facc15",
  drag: "#60a5fa",
  greet: "#38bdf8",
  wave: "#38bdf8",
  "look-a": "#38bdf8",
  "look-b": "#38bdf8",
});

export function normalizeBuiltinAction(action = "idle", facing = 1) {
  const raw = String(action || "idle").toLowerCase();
  const baseFacing = Number(facing) < 0 ? -1 : 1;
  switch (raw) {
    case "run-right":
      return { kind: "run", facing: 1 };
    case "run-left":
      return { kind: "run", facing: -1 };
    case "walk":
    case "run":
      return { kind: "run", facing: baseFacing };
    case "wave":
    case "greet":
      return { kind: "wave", facing: baseFacing };
    case "jump":
      return { kind: "jump", facing: baseFacing };
    case "happy":
    case "celebrate":
      return { kind: "happy", facing: baseFacing };
    case "fail":
    case "error":
      return { kind: "error", facing: baseFacing };
    case "wait":
    case "approve":
      return { kind: "approve", facing: baseFacing };
    case "review":
      return { kind: "review", facing: baseFacing };
    case "look-a":
      return { kind: "look", facing: 1 };
    case "look-b":
      return { kind: "look", facing: -1 };
    case "work":
    case "sleep":
    case "drag":
    case "idle":
      return { kind: raw, facing: baseFacing };
    default:
      return { kind: "idle", facing: baseFacing };
  }
}

// 16x16 body templates drawn inside a 20x20 canvas with padding for bounce & props.
const BODY_STAND_A = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "....KK....KK....",
  "................",
];

const BODY_STAND_B = [
  "................",
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "................",
];

const BODY_WALK_L = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "...KK......KK...",
  "..KK........KK..",
  "................",
];

const BODY_WALK_R = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  ".....KK..KK.....",
  ".....KK..KK.....",
  "................",
];

const BODY_SLEEP = [
  "................",
  "................",
  "................",
  "................",
  "....KK....KK....",
  "...KWWK..KWWK...",
  "..KWWWEKKWEWWK..",
  "..KWWWWWWWWWWK..",
  ".KWWKKKKKKKKWWK.",
  ".KWWKBBBBBBKWWK.",
  ".KWWKKKKKKKKWWK.",
  ".KSWWCCCCCCWWSK.",
  ".KSSWGGGGGGWSSK.",
  "..KKKKKKKKKKKK..",
  "................",
  "................",
];

const BODY_DRAG = [
  "...KK......KK...",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  ".KKKWWCCCCWWKKK.",
  "KW.KWWCDDDDCW.WK",
  "...KWWGGGGGGK...",
  "...KSWGGGGWSK...",
  "....KSSWWSSK....",
  "....KK....KK....",
  "...KK......KK...",
  "................",
];

const BODY_GREET = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWKKK.",
  "..KWWCDDDDCWWWK.",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "....KK....KK....",
  "................",
];

function px(ctx2d, x, y, w, h, color, unit) {
  ctx2d.fillStyle = color;
  ctx2d.fillRect(Math.round(x * unit), Math.round(y * unit), Math.ceil(w * unit), Math.ceil(h * unit));
}

export const BUILTIN_PETS = Object.freeze([
  { id: "classic", name: "小蓝", description: "经典蓝围巾像素小猫", palette: {} },
  { id: "mochi", name: "团子", description: "长耳朵的奶油小兔", palette: { W: "#fff7ed", S: "#fed7aa", C: "#f472b6", D: "#db2777", E: "#f9a8d4", G: "#ffffff", T: "#fdba74" } },
  { id: "spark", name: "闪闪", description: "薄荷绿的天线机器人", palette: { W: "#ccfbf1", S: "#99f6e4", C: "#14b8a6", D: "#0f766e", E: "#5eead4", G: "#f0fdfa", T: "#2dd4bf" } },
  { id: "ember", name: "橘子", description: "尖耳朵的橘色小狐狸", palette: { W: "#ffedd5", S: "#fdba74", C: "#f97316", D: "#c2410c", E: "#fb7185", G: "#fff7ed", T: "#ea580c" } },
]);

export function normalizeBuiltinVariant(value) {
  return BUILTIN_PETS.some(pet => pet.id === value) ? value : "classic";
}

function builtinTemplate(template, variant) {
  const source = [...template];
  const isSleep = template === BODY_SLEEP;
  const isDrag = template === BODY_DRAG;
  if (variant === "mochi") {
    if (isSleep || isDrag) return source;
    source[0] = "...KK......KK...";
    source[1] = "...KWK....KWK...";
    source[2] = "...KWK....KWK...";
    source[3] = "...KWEK..KWEK...";
    source[4] = "..KWWWKKKKWWWK..";
    source[5] = "..KWKKKKKKKKWK..";
  } else if (variant === "spark") {
    if (isSleep) {
      source[4] = "......KKKK......";
      source[5] = "....KKWWWWKK....";
      source[6] = "..KKWWWWWWWWKK..";
      source[7] = "..KWWWWWWWWWWK..";
    } else if (!isDrag) {
      source[0] = ".......KK.......";
      source[1] = "......KWWK......";
      source[2] = "..KKKKKKKKKKKK..";
      source[3] = "..KWWWWWWWWWWK..";
      source[4] = "..KWKKKKKKKKWK..";
    } else {
      source[0] = ".......KK.......";
      source[1] = "......KWWK......";
      source[2] = "..KKKKKKKKKKKK..";
    }
  } else if (variant === "ember") {
    if (isSleep || isDrag) return source;
    source[0] = "...KK......KK...";
    source[1] = "..KWWK....KWWK..";
    source[2] = "..KWEWKKKKWEWK..";
    source[3] = ".KWWWWWWWWWWWWK.";
    source[4] = ".KWKKKKKKKKKKWK.";
  }
  return source;
}

export function drawBuiltinPet(ctx2d, width, height, {
  action = "idle",
  frame = 0,
  facing = 1,
  reducedMotion = false,
  scheme = "light",
  variant = "classic",
} = {}) {
  ctx2d.clearRect(0, 0, width, height);
  ctx2d.imageSmoothingEnabled = false;

  const grid = 20;
  const unit = Math.min(width, height) / grid;
  const ox = (width - unit * grid) / 2;
  const oy = (height - unit * grid) / 2;

  const normalized = normalizeBuiltinAction(action, facing);
  const kind = normalized.kind;
  const effectiveFacing = normalized.facing;

  const f = reducedMotion ? 0 : (Math.abs(Math.floor(frame)) % 8);
  const eyeColor = ACTION_EYE_COLORS[String(action || "").toLowerCase()] || ACTION_EYE_COLORS[kind] || ACTION_EYE_COLORS.idle;
  const faceplate = scheme === "dark" ? "#0f172a" : "#1e293b";
  const builtinId = normalizeBuiltinVariant(variant);
  const palette = { ...BUILTIN_PALETTE_BASE, ...BUILTIN_PETS.find(pet => pet.id === builtinId).palette };

  let template = BODY_STAND_A;
  let offsetY = 3;
  let offsetX = 2;

  if (kind === "idle") {
    template = (f === 2 || f === 3 || f === 6 || f === 7) ? BODY_STAND_B : BODY_STAND_A;
  } else if (kind === "run") {
    template = f % 2 === 0 ? BODY_WALK_L : BODY_WALK_R;
    offsetY = f % 2 === 0 ? 2 : 3;
    offsetX = reducedMotion ? 2 : (f % 4 < 2 ? 2.4 : 1.8);
  } else if (kind === "work") {
    template = f % 4 < 2 ? BODY_STAND_A : BODY_STAND_B;
    offsetY = 3;
  } else if (kind === "review") {
    template = (f === 1 || f === 2 || f === 5 || f === 6) ? BODY_STAND_B : BODY_STAND_A;
    offsetY = f % 4 === 2 ? 2.6 : 3;
  } else if (kind === "approve") {
    template = f % 4 < 2 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 2 : 3;
  } else if (kind === "error") {
    template = BODY_STAND_A;
    offsetX = reducedMotion ? 2 : (f % 2 === 0 ? 1.4 : 2.6);
    offsetY = f % 4 < 2 ? 2.7 : 3;
  } else if (kind === "sleep") {
    template = BODY_SLEEP;
    offsetY = (f >= 4 && !reducedMotion) ? 3.5 : 3;
  } else if (kind === "jump") {
    const jumpArc = [3, 1.8, 0.5, 0.9, 2.2, 3, 2.5, 3];
    const jumpIdx = reducedMotion ? 2 : f;
    template = jumpArc[jumpIdx] < 2.2 ? BODY_DRAG : (jumpIdx === 5 ? BODY_STAND_B : BODY_GREET);
    offsetY = jumpArc[jumpIdx];
  } else if (kind === "happy") {
    template = f % 2 === 0 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 1.4 : 3;
  } else if (kind === "drag") {
    template = BODY_DRAG;
    offsetY = 2;
  } else if (kind === "wave") {
    template = f % 2 === 0 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 2.3 : 3;
  } else if (kind === "look") {
    template = f % 4 < 2 ? BODY_STAND_A : BODY_STAND_B;
    offsetY = 3;
  }

  ctx2d.save();
  ctx2d.translate(ox, oy);

  // Soft grounding shadow (omitted while dragged)
  if (kind !== "drag") {
    const shadowAlpha = scheme === "dark" ? 0.42 : 0.16;
    const shadowW = kind === "sleep" ? 12 : (offsetY < 1.4 ? 6 : (offsetY < 2.5 ? 8 : 10));
    const shadowX = (grid - shadowW) / 2;
    ctx2d.fillStyle = `rgba(15, 23, 42, ${shadowAlpha})`;
    ctx2d.fillRect(
      Math.round(shadowX * unit),
      Math.round(17.5 * unit),
      Math.round(shadowW * unit),
      Math.max(2, Math.round(1.3 * unit)),
    );
  }

  // Flip body horizontally for left facing
  ctx2d.save();
  if (effectiveFacing < 0) {
    ctx2d.translate(grid * unit, 0);
    ctx2d.scale(-1, 1);
  }

  // Motion wind/dust trails behind feet while running
  if (kind === "run" && !reducedMotion) {
    const dustX = f % 2 === 0 ? offsetX - 1.5 : offsetX - 0.5;
    px(ctx2d, Math.max(0, dustX), offsetY + 13, 1.5, 1, "#94a3b8", unit);
    px(ctx2d, Math.max(0, dustX - 1), offsetY + 11.5, 1, 1, "#cbd5e1", unit);
  }

  // Animated cute pixel tail on the left side
  if (kind !== "sleep") {
    const tailWag = reducedMotion ? 0 : (kind === "run" || kind === "happy" || kind === "jump" ? (f % 2 === 0 ? -1 : 0) : (f % 4 < 2 ? 0 : -1));
    px(ctx2d, offsetX - 1, offsetY + 10 + tailWag, 2, 2, palette.K, unit);
    px(ctx2d, offsetX - 1, offsetY + 9 + tailWag, 1, 2, palette.W, unit);
    px(ctx2d, offsetX - 1, offsetY + 8 + tailWag, 1, 1, palette.C, unit);
  }

  // Build once so every row keeps its original index when a variant changes the silhouette.
  const bodyTemplate = builtinTemplate(template, builtinId);
  for (let r = 0; r < bodyTemplate.length; r += 1) {
    const row = bodyTemplate[r];
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c];
      if (ch === ".") continue;
      const color = ch === "B" ? faceplate : palette[ch];
      if (!color) continue;
      px(ctx2d, offsetX + c, offsetY + r, 1, 1, color, unit);
    }
  }

  // Draw expressive eyes inside visor
  const eyeRow = template === BODY_STAND_B
    ? offsetY + 6
    : (template === BODY_SLEEP ? offsetY + 9 : offsetY + 5);
  const leftEyeX = offsetX + 6;
  const rightEyeX = offsetX + 9;

  if (kind === "sleep") {
    px(ctx2d, leftEyeX, eyeRow, 2, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 1, eyeColor, unit);
  } else if (kind === "happy" || kind === "jump" || kind === "wave") {
    px(ctx2d, leftEyeX, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + 1, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX - 1, eyeRow + 1, 1, 1, "#fb7185", unit);
    px(ctx2d, rightEyeX + 2, eyeRow + 1, 1, 1, "#fb7185", unit);
  } else if (kind === "error") {
    px(ctx2d, leftEyeX, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow + 1, 1, 1, eyeColor, unit);
  } else if (kind === "drag") {
    px(ctx2d, leftEyeX, eyeRow, 2, 2, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 2, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow, 1, 1, "#ffffff", unit);
    px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, "#ffffff", unit);
  } else if (kind === "work") {
    const scanShift = reducedMotion ? 0 : (f % 4 < 2 ? 0 : 1);
    px(ctx2d, leftEyeX + scanShift, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + scanShift, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX, eyeRow, 2, 1, "#0284c7", unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 1, "#0284c7", unit);
  } else if (kind === "review") {
    const glance = reducedMotion ? 0 : (f % 4 === 1 ? 1 : (f % 4 === 3 ? -0.5 : 0));
    px(ctx2d, leftEyeX + glance, eyeRow, 1, 2, eyeColor, unit);
    px(ctx2d, rightEyeX + glance, eyeRow, 1, 2, eyeColor, unit);
    px(ctx2d, leftEyeX + glance, eyeRow, 1, 1, "#d1fae5", unit);
    px(ctx2d, rightEyeX + glance, eyeRow, 1, 1, "#d1fae5", unit);
  } else if (kind === "look") {
    const dx = reducedMotion ? 0 : (f % 4 < 2 ? 1 : 0);
    const dy = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, leftEyeX + dx, eyeRow + dy, 1, 1.5, eyeColor, unit);
    px(ctx2d, rightEyeX + dx, eyeRow + dy, 1, 1.5, eyeColor, unit);
  } else {
    const blinking = !reducedMotion && kind === "idle" && f === 7;
    if (blinking) {
      px(ctx2d, leftEyeX, eyeRow + 1, 2, 1, eyeColor, unit);
      px(ctx2d, rightEyeX, eyeRow + 1, 2, 1, eyeColor, unit);
    } else {
      px(ctx2d, leftEyeX, eyeRow, 1, 2, eyeColor, unit);
      px(ctx2d, rightEyeX + 1, eyeRow, 1, 2, eyeColor, unit);
      px(ctx2d, leftEyeX, eyeRow, 1, 1, "#e0f2fe", unit);
      px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, "#e0f2fe", unit);
    }
  }

  ctx2d.restore();

  // State-specific floating pixel props (unflipped so signs/Zzz stay legible)
  if (kind === "work") {
    const dotPhase = reducedMotion ? 0 : (f % 3);
    px(ctx2d, 7, 1, 1, 1, dotPhase === 0 ? "#22d3ee" : "#94a3b8", unit);
    px(ctx2d, 10, 1, 1, 1, dotPhase === 1 ? "#22d3ee" : "#94a3b8", unit);
    px(ctx2d, 13, 1, 1, 1, dotPhase === 2 ? "#22d3ee" : "#94a3b8", unit);
  } else if (kind === "review") {
    const bob = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.5);
    px(ctx2d, 14, 1 + bob, 5, 5, "#047857", unit);
    px(ctx2d, 15, 2 + bob, 3, 3, "#34d399", unit);
    px(ctx2d, 15.4, 3.2 + bob, 1, 1, "#ffffff", unit);
    px(ctx2d, 16.2, 3.8 + bob, 1, 1, "#ffffff", unit);
    px(ctx2d, 17, 2.5 + bob, 1, 1.4, "#ffffff", unit);
  } else if (kind === "approve") {
    const pulseY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, 14, 1 + pulseY, 5, 5, "#b45309", unit);
    px(ctx2d, 15, 2 + pulseY, 3, 3, "#fbbf24", unit);
    px(ctx2d, 16, 2 + pulseY, 1, 2, "#1e293b", unit);
    px(ctx2d, 16, 4.3 + pulseY, 1, 0.8, "#1e293b", unit);
  } else if (kind === "error") {
    const sparkY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, 14, 1 + sparkY, 5, 5, "#9f1239", unit);
    px(ctx2d, 15, 2 + sparkY, 3, 3, "#fb7185", unit);
    px(ctx2d, 16, 2 + sparkY, 1, 2, "#ffffff", unit);
    px(ctx2d, 16, 4.3 + sparkY, 1, 0.8, "#ffffff", unit);
  } else if (kind === "sleep") {
    const rise = reducedMotion ? 0 : ((f % 4) * 0.5);
    px(ctx2d, 13, 4 - rise, 2, 1, "#818cf8", unit);
    px(ctx2d, 14, 5 - rise, 1, 1, "#818cf8", unit);
    px(ctx2d, 13, 6 - rise, 2, 1, "#818cf8", unit);
    if (f % 4 >= 1 || reducedMotion) {
      px(ctx2d, 16, 2 - rise * 0.5, 2, 1, "#a5b4fc", unit);
      px(ctx2d, 16, 3 - rise * 0.5, 2, 1, "#a5b4fc", unit);
    }
  } else if (kind === "happy" || kind === "jump") {
    const floatY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.8);
    px(ctx2d, 4, 1 + floatY, 1, 3, "#facc15", unit);
    px(ctx2d, 3, 2 + floatY, 3, 1, "#facc15", unit);
    if (kind === "happy") {
      px(ctx2d, 14, 1 + floatY, 1, 1, "#fb7185", unit);
      px(ctx2d, 16, 1 + floatY, 1, 1, "#fb7185", unit);
      px(ctx2d, 14, 2 + floatY, 3, 1, "#fb7185", unit);
      px(ctx2d, 15, 3 + floatY, 1, 1, "#fb7185", unit);
    } else {
      px(ctx2d, 15, 1 + floatY, 1, 3, "#38bdf8", unit);
      px(ctx2d, 14, 2 + floatY, 3, 1, "#38bdf8", unit);
    }
  } else if (kind === "wave") {
    const waveY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.7);
    px(ctx2d, 15, 1.5 + waveY, 1, 3, "#38bdf8", unit);
    px(ctx2d, 14, 2.5 + waveY, 3, 1, "#38bdf8", unit);
  }

  ctx2d.restore();
}

export function drawSpriteFrame(ctx2d, width, height, sheetSource, {
  action = "idle",
  frame = 0,
  facing = 1,
  config = null,
  reducedMotion = false,
  activeFrames = 0,
  trimFrames = 0,
} = {}) {
  ctx2d.clearRect(0, 0, width, height);
  if (!sheetSource || !sheetSource.width || !sheetSource.height) return;

  const grid = config || inferSpriteGrid(sheetSource.width, sheetSource.height);
  const rows = clampInt(grid.rows, 1, 24, 9);
  const cols = clampInt(grid.cols, 1, 32, 4);
  const normalizedAction = String(action || "idle").toLowerCase();
  const isCodexLayout = grid.spec === "codex-9" || grid.spec === "codex-11";
  const rowIndex = resolveActionRow(normalizedAction, grid, facing);

  let maxCol = cols;
  const declaredFrames = activeFrames > 0
    ? activeFrames
    : (isCodexLayout ? resolveActionFrameCount(normalizedAction, grid, facing) : 0);
  if (declaredFrames > 0) maxCol = Math.min(cols, declaredFrames);
  if (trimFrames > 0) maxCol = Math.min(maxCol, trimFrames);
  if (maxCol < 1) maxCol = 1;

  const colIndex = reducedMotion
    ? Math.min(1, maxCol) - 1
    : (Math.abs(Math.floor(frame)) % maxCol);

  const sw = sheetSource.width / cols;
  const sh = sheetSource.height / rows;
  const sx = colIndex * sw;
  const sy = rowIndex * sh;

  const scale = Math.min(width / sw, height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) / 2;

  // Codex 9/11 sheets draw row 2 ("run-left") already facing left; flipping it
  // again would invert it back to right. Only mirror when no dedicated row exists.
  const rowIsDedicatedLeft = isCodexLayout && rowIndex === 2;
  const rowIsDedicatedRight = isCodexLayout && rowIndex === 1;
  let shouldFlipX = false;
  if (normalizedAction === "run-left") {
    shouldFlipX = !rowIsDedicatedLeft;
  } else if (normalizedAction === "run-right") {
    shouldFlipX = false;
  } else if (rowIsDedicatedLeft || rowIsDedicatedRight) {
    shouldFlipX = false;
  } else {
    shouldFlipX = facing < 0;
  }

  ctx2d.save();
  ctx2d.imageSmoothingEnabled = sw > 128 || sh > 128;
  if (shouldFlipX) {
    ctx2d.translate(width, 0);
    ctx2d.scale(-1, 1);
  }
  ctx2d.drawImage(sheetSource, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx2d.restore();
}

/* -------------------------------------------------------------------------- */
/* Session & Approval Classifier                                              */
/* -------------------------------------------------------------------------- */

function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e12 ? asNum : asNum * 1000;
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function normalizeListResponse(raw) {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.items)) return raw.items;
    if (Array.isArray(raw.sessions)) return raw.sessions;
    if (Array.isArray(raw.data)) return raw.data;
  }
  return [];
}

function parsePendingInteraction(...values) {
  for (const raw of values) {
    if (raw === undefined) continue;
    const text = firstNonEmptyString(raw);
    const lower = text.toLowerCase();
    if (raw === null || raw === false || raw === "" || ["none", "null", "undefined"].includes(lower)) {
      return { active: false, explicitNone: true, kind: "", id: "" };
    }
    if (!text) continue;
    if (lower === "approval" || lower === "question") {
      return { active: true, kind: lower, id: "" };
    }
    return { active: true, kind: "approval", id: text };
  }
  return { active: false, kind: "", id: "" };
}

function normalizeSessionItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = firstNonEmptyString(raw.id, raw.session_id, raw.sessionId);
  if (!id) return null;
  const status = firstNonEmptyString(raw.status, raw.state).toLowerCase();
  const activity = firstNonEmptyString(raw.activity).toLowerCase();
  const phase = firstNonEmptyString(raw.phase).toLowerCase();
  const pendingInfo = parsePendingInteraction(raw.pending_interaction, raw.pendingInteraction);
  return {
    id,
    title: firstNonEmptyString(raw.title, raw.name) || `会话 ${id.slice(0, 8)}`,
    status,
    activity,
    phase: SESSION_PHASES.has(phase) ? phase : "",
    archived: Boolean(raw.archived),
    busy: Boolean(raw.busy),
    mainTurnActive: Boolean(raw.main_turn_active ?? raw.mainTurnActive),
    pendingInteraction: pendingInfo.active ? (pendingInfo.id || pendingInfo.kind) : "",
    pendingInteractionKind: pendingInfo.kind,
    pendingInteractionId: pendingInfo.id,
    hasPendingInteraction: pendingInfo.active,
    pendingCleared: pendingInfo.explicitNone === true,
    lastTurnReason: firstNonEmptyString(raw.last_turn_reason, raw.lastTurnReason),
    updatedAtMs: parseTimestampMs(
      raw.updated_at ?? raw.updatedAt ?? raw.last_activity ?? raw.lastActivity ?? raw.created_at ?? raw.createdAt,
    ),
    raw,
  };
}

function isReasonAnError(reason) {
  const lower = String(reason || "").toLowerCase();
  if (!lower) return false;
  return (
    lower.includes("error")
    || lower.includes("fail")
    || lower.includes("timeout")
    || lower.includes("429")
    || lower.includes("rate_limit")
    || lower.includes("crash")
    || lower.includes("exception")
  );
}

function extractSessionApprovals(session, view, activityHint, phase) {
  const found = [];
  const seen = new Set();
  const push = (interactionId, toolName) => {
    const key = `${session.id}:${interactionId || toolName || "pending"}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({
      key,
      sessionId: session.id,
      sessionTitle: session.title,
      interactionId: interactionId || "",
      toolName: toolName || "待审批操作",
    });
  };

  const approvals = Array.isArray(view?.approvals) ? view.approvals : [];
  for (const approval of approvals) {
    if (!approval?.id || activityHint?.endedInteractions?.has(approval.id)) continue;
    push(approval.id, approval.toolName || (approval.questions?.length ? "交互提问" : approval.title));
  }
  for (const [id, info] of activityHint?.pending || []) push(id, info.toolName);
  const ended = activityHint?.endedInteractions;
  const hasPendingFlag = session.hasPendingInteraction || WAITING_APPROVAL_STATES.has(session.status)
    || WAITING_APPROVAL_STATES.has(session.activity);
  const pendingId = session.pendingInteractionId;
  if (!found.length && (phase === "awaiting_approval" || hasPendingFlag && (pendingId ? !ended?.has(pendingId) : !ended?.size))) {
    push(ended?.has(pendingId) ? "" : pendingId, session.pendingInteractionKind === "question" ? "交互提问" : "待审批操作");
  }
  return found;
}

function classifyPetSession(session, view, hint) {
  const viewPhase = firstNonEmptyString(view?.session?.phase, view?.phase).toLowerCase();
  const phase = session.phase || (SESSION_PHASES.has(viewPhase) ? viewPhase : "");
  const turnEnded = hint?.turnEndedMs > 0 && session.updatedAtMs <= hint.turnEndedMs;
  const failureReason = firstNonEmptyString(hint?.lastError, view?.turnsError, session.lastTurnReason, session.status, "会话异常中断");
  if (phase && !(turnEnded && (phase === "running" || phase === "awaiting_approval"))) {
    if (phase === "awaiting_approval") return { approvals: extractSessionApprovals(session, view, hint, phase) };
    return { phase, reason: failureReason };
  }

  const pending = session.pendingCleared || turnEnded ? [] : extractSessionApprovals(session, view, hint);
  if (pending.length) return { approvals: pending };

  const viewSession = normalizeSessionItem({ ...view?.session, id: session.id });
  const listIdle = session.status === "idle" || session.activity === "idle";
  const viewIdle = viewSession.status === "idle" || viewSession.activity === "idle";
  const listRunning = session.busy || session.mainTurnActive || ACTIVE_SESSION_STATES.has(session.activity)
    || (!listIdle && ACTIVE_SESSION_STATES.has(session.status));
  const viewRunning = viewSession.busy || viewSession.mainTurnActive
    || ACTIVE_SESSION_STATES.has(viewSession.activity) || (!viewIdle && ACTIVE_SESSION_STATES.has(viewSession.status));
  const running = !turnEnded && (listRunning || (!listIdle && viewRunning));
  const error = ERROR_SESSION_STATES.has(session.status) || ERROR_SESSION_STATES.has(session.activity)
    || (!listIdle && (ERROR_SESSION_STATES.has(viewSession.status) || ERROR_SESSION_STATES.has(viewSession.activity)))
    || (typeof view?.turnsError === "string" && view.turnsError !== hint?.ignoredTurnsError && view.turnsError.trim())
    || (!running && (hint?.lastError || isReasonAnError(session.lastTurnReason)));
  if (error) return { phase: "error", reason: failureReason };
  return { phase: running ? "running" : "idle" };
}

export function classifySessionSummary({ rawSessions = [], viewsById = new Map(), activityById = new Map() } = {}) {
  const approvals = [];
  const errors = [];
  const running = [];
  const sessions = rawSessions.map(normalizeSessionItem).filter(Boolean);

  for (const session of sessions) {
    if (session.archived) continue;
    const view = viewsById.get(session.id) || null;
    const hint = activityById.get(session.id) || null;

    const result = classifyPetSession(session, view, hint);
    const item = { sessionId: session.id, sessionTitle: session.title };
    if (result.approvals) approvals.push(...result.approvals);
    else if (result.phase === "error") errors.push({ ...item, reason: result.reason });
    else if (result.phase === "running" || result.phase === "background") running.push(item);
  }

  return {
    approvals,
    errors,
    running,
    scannedCount: sessions.length,
  };
}

/* -------------------------------------------------------------------------- */
/* DOM & Theme Helpers (Zero innerHTML)                                       */
/* -------------------------------------------------------------------------- */

const SHARED_CLASSES = {
  "pet-title": "ekdp-p-title",
  "pet-card": "ekdp-p-card",
  "pet-badge": "ekdp-kit-badge",
  "pet-btn": "ekdp-p-btn ekdp-p-btn-sm",
  "pet-input": "ekdp-p-input",
  "pet-select": "ekdp-p-select",
};

function surfaceClasses(value) {
  const classes = String(value);
  const names = classes.split(/\s+/);
  const shared = names.map(name => Object.hasOwn(SHARED_CLASSES, name) ? SHARED_CLASSES[name] : "").filter(Boolean);
  if (shared.some(name => name.startsWith("ekdp-p-btn "))) {
    if (names.some(name => /(?:^|--|is-)primary$/.test(name))) shared.push("ekdp-p-btn-primary");
    else if (names.some(name => /(?:^|--|is-)danger$/.test(name))) shared.push("ekdp-p-btn-danger");
    else if (names.some(name => /(?:^|--|is-)(?:ghost|quiet)$/.test(name))) shared.push("ekdp-p-btn-ghost");
  }
  return shared.length ? classes + " " + shared.join(" ") : classes;
}

function el(doc, tag, attrs = {}, children = []) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "text") {
      node.textContent = String(value);
    } else if (key === "class") {
      node.className = surfaceClasses(value);
    } else if (key === "style" && typeof value === "string") {
      node.setAttribute("style", value);
    } else if (key === "checked" || key === "disabled" || key === "selected" || key === "open" || key === "multiple") {
      node[key] = Boolean(value);
    } else if (key === "value") {
      node.value = String(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.append(doc.createTextNode(String(child)));
    } else {
      node.append(child);
    }
  }
  return node;
}

function svgIcon(doc, pathD, size = 15) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS(ns, "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}

function observeHostTheme(ctx, root, applyScheme = () => {}) {
  const applyTheme = theme => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

function safeSubscribe(ctx, scopeName, listener) {
  const fn = typeof ctx?.events?.on === "function"
    ? ctx.events.on.bind(ctx.events)
    : (typeof ctx?.events?.subscribe === "function" ? ctx.events.subscribe.bind(ctx.events) : null);
  if (!fn) return { dispose() {} };
  try {
    const handle = fn(scopeName, listener);
    if (handle && typeof handle.dispose === "function") return handle;
    if (typeof handle === "function") return { dispose: handle };
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scopeName} 事件失败：${errorText(cause)}`);
  }
  return { dispose() {} };
}

/* -------------------------------------------------------------------------- */
/* Scoped Shadow DOM Styles (Following DESIGN.md Tokens)                      */
/* -------------------------------------------------------------------------- */

const FLOATING_CSS = `
.ekdp-pet-floating { pointer-events: none; font-family: var(--ekdp-font-ui); }
:where(.ekdp-pet-floating) * { box-sizing: border-box; }
:where(.ekdp-pet-floating) .pet-stage { position: fixed; left: 0; top: 0; pointer-events: auto; user-select: none; touch-action: none; display: inline-flex; flex-direction: column; align-items: center; z-index: 9300; will-change: transform; -webkit-app-region: no-drag; }
:where(.ekdp-pet-floating) .pet-stage.is-hidden { display: none; }
:where(.ekdp-pet-floating) .pet-stage.is-snapping { transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1); }
:where(.ekdp-pet-floating) .pet-body-btn { position: relative; display: inline-flex; align-items: center; justify-content: center; padding: 0; margin: 0; border: none; background: transparent; border-radius: var(--ekdp-radius-lg); cursor: grab; outline: none; transition: transform 140ms ease; }
:where(.ekdp-pet-floating) .pet-body-btn:hover { transform: translateY(-1px); }
:where(.ekdp-pet-floating) .pet-body-btn.is-dragging { cursor: grabbing; transform: scale(1.04); }
:where(.ekdp-pet-floating) .pet-body-btn:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 2px; }
:where(.ekdp-pet-floating) .pet-canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; pointer-events: none; }
:where(.ekdp-pet-floating) .pet-status-dot { position: absolute; right: 2px; bottom: 2px; width: 9px; height: 9px; border-radius: 999px; border: 1.5px solid var(--ekdp-surface); background: transparent; opacity: 0; transition: opacity 150ms ease, background-color 150ms ease; pointer-events: none; }
:where(.ekdp-pet-floating) .pet-status-dot.is-work { opacity: 1; background: var(--ekdp-accent); }
:where(.ekdp-pet-floating) .pet-status-dot.is-approve { opacity: 1; background: var(--ekdp-warning); }
:where(.ekdp-pet-floating) .pet-status-dot.is-error { opacity: 1; background: var(--ekdp-danger); }
:where(.ekdp-pet-floating) .pet-bubble { position: absolute; bottom: calc(100% + 8px); display: none; align-items: center; gap: 6px; max-width: 248px; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text); box-shadow: var(--ekdp-shadow-md); font-size: 12px; line-height: 1.35; white-space: nowrap; pointer-events: auto; z-index: 2; }
:where(.ekdp-pet-floating) .pet-bubble.is-visible { display: inline-flex; }
:where(.ekdp-pet-floating) .pet-bubble.align-left { left: 0; }
:where(.ekdp-pet-floating) .pet-bubble.align-right { right: 0; }
:where(.ekdp-pet-floating) .pet-bubble.pos-below { bottom: auto; top: calc(100% + 8px); }
:where(.ekdp-pet-floating) .pet-bubble.is-approve { border-color: color-mix(in srgb, var(--ekdp-warning) 46%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-warning) 14%, var(--ekdp-surface)); color: var(--ekdp-warning); font-weight: 600; }
:where(.ekdp-pet-floating) .pet-bubble.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 46%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-danger) 14%, var(--ekdp-surface)); color: var(--ekdp-danger); font-weight: 500; }
:where(.ekdp-pet-floating) .pet-bubble-main { display: inline-flex; align-items: center; gap: 6px; border: none; padding: 0; margin: 0; background: transparent; color: inherit; font: inherit; cursor: default; min-width: 0; text-align: left; }
:where(.ekdp-pet-floating) .pet-bubble-main.is-clickable { cursor: pointer; }
:where(.ekdp-pet-floating) .pet-bubble-main.is-clickable:hover { text-decoration: underline; }
:where(.ekdp-pet-floating) .pet-bubble-main:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 2px; border-radius: var(--ekdp-radius-sm); }
:where(.ekdp-pet-floating) .pet-bubble-text { overflow: hidden; text-overflow: ellipsis; max-width: 205px; }
:where(.ekdp-pet-floating) .pet-bubble-pulse { width: 7px; height: 7px; border-radius: 999px; background: currentColor; flex-shrink: 0; }
:where(.ekdp-pet-floating) .pet-bubble-close { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; padding: 0; border: none; border-radius: var(--ekdp-radius-sm); background: transparent; color: inherit; opacity: 0.72; cursor: pointer; flex-shrink: 0; }
:where(.ekdp-pet-floating) .pet-bubble-close:hover { opacity: 1; background: rgba(127, 127, 127, 0.14); }
:where(.ekdp-pet-floating) .pet-mini-bar { position: absolute; top: calc(100% + 4px); display: inline-flex; align-items: center; gap: 2px; padding: 3px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); box-shadow: var(--ekdp-shadow-md); opacity: 0; pointer-events: none; transform: translateY(-2px); transition: opacity 140ms ease, transform 140ms ease; z-index: 3; }
:where(.ekdp-pet-floating) .pet-mini-bar::before { content: ""; position: absolute; left: -6px; right: -6px; top: -10px; height: 12px; background: transparent; }
:where(.ekdp-pet-floating) .pet-stage:hover .pet-mini-bar, :where(.ekdp-pet-floating) .pet-stage:focus-within .pet-mini-bar { opacity: 1; pointer-events: auto; transform: translateY(0); }
:where(.ekdp-pet-floating) .pet-stage.is-dragging .pet-mini-bar { opacity: 0; pointer-events: none; }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-above { top: auto; bottom: calc(100% + 4px); }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-above::before { top: auto; bottom: -10px; height: 12px; }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-side-left { top: 50%; bottom: auto; left: auto; right: calc(100% + 4px); transform: translateY(-50%) translateX(2px); }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-side-left::before { top: -6px; bottom: -6px; left: auto; right: -10px; width: 12px; height: auto; }
:where(.ekdp-pet-floating) .pet-stage:hover .pet-mini-bar.pos-side-left, :where(.ekdp-pet-floating) .pet-stage:focus-within .pet-mini-bar.pos-side-left { transform: translateY(-50%) translateX(0); }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-side-right { top: 50%; bottom: auto; left: calc(100% + 4px); right: auto; transform: translateY(-50%) translateX(-2px); }
:where(.ekdp-pet-floating) .pet-mini-bar.pos-side-right::before { top: -6px; bottom: -6px; left: -10px; right: auto; width: 12px; height: auto; }
:where(.ekdp-pet-floating) .pet-stage:hover .pet-mini-bar.pos-side-right, :where(.ekdp-pet-floating) .pet-stage:focus-within .pet-mini-bar.pos-side-right { transform: translateY(-50%) translateX(0); }
:where(.ekdp-pet-floating) .pet-mini-btn { border: none; background: transparent; color: var(--ekdp-text-muted); font-family: var(--ekdp-font-ui); font-size: 11px; font-weight: 500; padding: 3px 6px; border-radius: var(--ekdp-radius-sm); cursor: pointer; white-space: nowrap; }
:where(.ekdp-pet-floating) .pet-mini-btn:hover { background: var(--ekdp-bg-secondary); color: var(--ekdp-text); }
:where(.ekdp-pet-floating) .pet-mini-btn:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
@media (prefers-reduced-motion: reduce) {
  :where(.ekdp-pet-floating) .pet-stage.is-snapping, :where(.ekdp-pet-floating) .pet-body-btn, :where(.ekdp-pet-floating) .pet-mini-bar, :where(.ekdp-pet-floating) .pet-status-dot { transition: none; }
}
`;

const PANEL_CSS = `
.ekdp-pet-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; min-height: 0; height: 100%; color: var(--ekdp-text); font-family: var(--ekdp-font-ui); font-size: 13px; line-height: 1.45; }
:where(.ekdp-pet-panel) * { box-sizing: border-box; }
:where(.ekdp-pet-panel) .pet-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--ekdp-bg); color: var(--ekdp-text); overflow: hidden; }
:where(.ekdp-pet-panel) .pet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 12px; border-bottom: 1px solid var(--ekdp-line); background: var(--ekdp-bg); flex-shrink: 0; flex-wrap: wrap; }
:where(.ekdp-pet-panel) .pet-head-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
:where(.ekdp-pet-panel) .pet-head-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); flex-shrink: 0; }
:where(.ekdp-pet-panel) .pet-title { color: var(--ekdp-text); white-space: nowrap; }
:where(.ekdp-pet-panel) .pet-head-actions { display: flex; align-items: center; gap: 6px; }
:where(.ekdp-pet-panel) .pet-body { display: flex; flex-direction: column; gap: 12px; padding: 12px; overflow-y: auto; flex: 1 1 auto; min-height: 0; }
:where(.ekdp-pet-panel) .pet-card { display: flex; flex-direction: column; gap: 10px; padding: 11px 12px; }
:where(.ekdp-pet-panel) .pet-card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
:where(.ekdp-pet-panel) .pet-card-title { margin: 0; font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }
:where(.ekdp-pet-panel) .pet-sub { font-size: 11.5px; color: var(--ekdp-text-muted); }
:where(.ekdp-pet-panel) .pet-badge { gap: 4px; background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); }
:where(.ekdp-pet-panel) .pet-badge.is-accent { background: color-mix(in srgb, var(--ekdp-accent) 13%, transparent); color: var(--ekdp-accent); }
:where(.ekdp-pet-panel) .pet-badge.is-warn { background: color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color: var(--ekdp-warning); }
:where(.ekdp-pet-panel) .pet-badge.is-danger { background: color-mix(in srgb, var(--ekdp-danger) 16%, transparent); color: var(--ekdp-danger); }
:where(.ekdp-pet-panel) .pet-badge.is-success { background: color-mix(in srgb, var(--ekdp-success) 15%, transparent); color: var(--ekdp-success); }
:where(.ekdp-pet-panel) .pet-btn:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-pet-panel) .pet-btn.is-primary { border-color: var(--ekdp-accent); }
:where(.ekdp-pet-panel) .pet-btn.is-primary:hover:not(:disabled) { filter: brightness(1.06); }
:where(.ekdp-pet-panel) .pet-btn.is-danger { border-color: color-mix(in srgb, var(--ekdp-danger) 40%, transparent); }
:where(.ekdp-pet-panel) .pet-btn.is-ghost { border-color: transparent; }
:where(.ekdp-pet-panel) .pet-preview-row { display: flex; align-items: center; gap: 12px; }
:where(.ekdp-pet-panel) .pet-preview-box { width: 78px; height: 78px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
:where(.ekdp-pet-panel) .pet-preview-canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; }
:where(.ekdp-pet-panel) .pet-preview-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 auto; }
:where(.ekdp-pet-panel) .pet-preview-name { font-size: 13px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ekdp-pet-panel) .pet-chip-row { display: flex; flex-wrap: wrap; gap: 5px; }
:where(.ekdp-pet-panel) .pet-chip { padding: 3px 8px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-muted); font-family: var(--ekdp-font-ui); font-size: 11px; cursor: pointer; transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease; }
:where(.ekdp-pet-panel) .pet-chip:hover { color: var(--ekdp-text); background: var(--ekdp-hover); }
:where(.ekdp-pet-panel) .pet-chip.is-active { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 12%, transparent); color: var(--ekdp-accent); font-weight: 600; }
:where(.ekdp-pet-panel) .pet-chip:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-pet-panel) .pet-motion-toggle { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text-secondary); font-family: var(--ekdp-font-ui); font-size: 11px; font-weight: 500; cursor: pointer; transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease; }
:where(.ekdp-pet-panel) .pet-motion-toggle:hover { border-color: var(--ekdp-accent); color: var(--ekdp-text); }
:where(.ekdp-pet-panel) .pet-motion-toggle.is-smooth { border-color: color-mix(in srgb, var(--ekdp-success) 42%, var(--ekdp-line)); background: color-mix(in srgb, var(--ekdp-success) 12%, transparent); color: var(--ekdp-success); }
:where(.ekdp-pet-panel) .pet-motion-toggle:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-pet-panel) .pet-motion-dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; flex-shrink: 0; }
:where(.ekdp-pet-panel) .pet-preview-hint { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-pet-panel) .pet-quick-prefs { display: flex; flex-direction: column; gap: 8px; padding-top: 8px; border-top: 1px solid var(--ekdp-line); }
:where(.ekdp-pet-panel) .pet-pref-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--ekdp-text-secondary); }
:where(.ekdp-pet-panel) .pet-seg { display: inline-flex; align-items: center; gap: 3px; padding: 2px; border-radius: var(--ekdp-radius-sm); border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); }
:where(.ekdp-pet-panel) .pet-seg-btn { border: none; background: transparent; color: var(--ekdp-text-muted); font-family: var(--ekdp-font-ui); font-size: 11px; padding: 3px 8px; border-radius: var(--ekdp-radius-sm); cursor: pointer; }
:where(.ekdp-pet-panel) .pet-seg-btn:hover { color: var(--ekdp-text); }
:where(.ekdp-pet-panel) .pet-seg-btn.is-active { background: var(--ekdp-surface); color: var(--ekdp-accent); font-weight: 600; box-shadow: var(--ekdp-shadow-sm); }
:where(.ekdp-pet-panel) .pet-seg-btn:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-pet-panel) .pet-switch { position: relative; display: inline-flex; align-items: center; width: 32px; height: 18px; padding: 2px; border-radius: 999px; border: 1px solid var(--ekdp-border); background: var(--ekdp-bg-secondary); cursor: pointer; flex-shrink: 0; transition: background-color 140ms ease, border-color 140ms ease; }
:where(.ekdp-pet-panel) .pet-switch.is-on { border-color: transparent; background: var(--ekdp-accent); }
:where(.ekdp-pet-panel) .pet-switch-thumb { width: 12px; height: 12px; border-radius: 999px; background: var(--ekdp-text-muted); transition: transform 140ms ease, background-color 140ms ease; }
:where(.ekdp-pet-panel) .pet-switch.is-on .pet-switch-thumb { transform: translateX(14px); background: #ffffff; }
:where(.ekdp-pet-panel) .pet-switch:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 2px; }
:where(.ekdp-pet-panel) .pet-session-bar { display: flex; flex-direction: column; gap: 8px; padding: 8px 10px; border-radius: 6px; background: var(--ekdp-bg-secondary); }
:where(.ekdp-pet-panel) .pet-session-metrics { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; font-variant-numeric: tabular-nums; }
:where(.ekdp-pet-panel) .pet-session-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
:where(.ekdp-pet-panel) .pet-session-list { display: flex; flex-direction: column; gap: 4px; margin-top: 2px; padding-top: 6px; border-top: 1px solid var(--ekdp-line); }
:where(.ekdp-pet-panel) .pet-session-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 6px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-surface); color: var(--ekdp-text); font-size: 11.5px; cursor: pointer; text-align: left; }
:where(.ekdp-pet-panel) .pet-session-row:hover { border-color: var(--ekdp-accent); background: var(--ekdp-hover); }
:where(.ekdp-pet-panel) .pet-session-row-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; min-width: 0; }
:where(.ekdp-pet-panel) .pet-notice { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-radius: 6px; font-size: 12px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); color: var(--ekdp-text); }
:where(.ekdp-pet-panel) .pet-notice.is-error { border-color: color-mix(in srgb, var(--ekdp-danger) 42%, transparent); background: color-mix(in srgb, var(--ekdp-danger) 10%, var(--ekdp-surface)); color: var(--ekdp-danger); }
:where(.ekdp-pet-panel) .pet-notice.is-success { border-color: color-mix(in srgb, var(--ekdp-success) 40%, transparent); background: color-mix(in srgb, var(--ekdp-success) 10%, var(--ekdp-surface)); color: var(--ekdp-success); }
:where(.ekdp-pet-panel) .pet-quota { display: flex; flex-direction: column; gap: 5px; }
:where(.ekdp-pet-panel) .pet-quota-top { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; }
:where(.ekdp-pet-panel) .pet-quota-track { height: 6px; border-radius: 999px; background: var(--ekdp-bg-secondary); overflow: hidden; }
:where(.ekdp-pet-panel) .pet-quota-fill { height: 100%; border-radius: 999px; background: var(--ekdp-accent); }
:where(.ekdp-pet-panel) .pet-quota-fill.is-warn { background: var(--ekdp-warning); }
:where(.ekdp-pet-panel) .pet-quota-fill.is-danger { background: var(--ekdp-danger); }
:where(.ekdp-pet-panel) .pet-dropzone { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 12px 10px; border-radius: 8px; border: 1.5px dashed var(--ekdp-line); background: var(--ekdp-bg-secondary); text-align: center; cursor: pointer; transition: border-color 140ms ease, background-color 140ms ease; }
:where(.ekdp-pet-panel) .pet-dropzone:hover, :where(.ekdp-pet-panel) .pet-dropzone.is-dragover { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 7%, var(--ekdp-bg-secondary)); }
:where(.ekdp-pet-panel) .pet-dropzone-title { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); }
:where(.ekdp-pet-panel) .pet-dropzone-sub { font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-pet-panel) .pet-grid-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 9px; border-radius: 6px; background: var(--ekdp-bg-secondary); }
:where(.ekdp-pet-panel) .pet-field { display: flex; flex-direction: column; gap: 3px; }
:where(.ekdp-pet-panel) .pet-field label { font-size: 11px; color: var(--ekdp-text-muted); }
:where(.ekdp-pet-panel) .pet-input, :where(.ekdp-pet-panel) .pet-select { width: 100%; padding: 4px 7px; }
:where(.ekdp-pet-panel) .pet-input:focus-visible, :where(.ekdp-pet-panel) .pet-select:focus-visible { outline: 2px solid var(--ekdp-accent); outline-offset: 1px; }
:where(.ekdp-pet-panel) .pet-lib-list { display: flex; flex-direction: column; gap: 6px; }
:where(.ekdp-pet-panel) .pet-lib-item { display: flex; align-items: center; gap: 9px; padding: 7px 8px; border-radius: 8px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg); }
:where(.ekdp-pet-panel) .pet-lib-item.is-active { border-color: var(--ekdp-accent); background: color-mix(in srgb, var(--ekdp-accent) 6%, var(--ekdp-surface)); }
:where(.ekdp-pet-panel) .pet-thumb { width: 40px; height: 40px; border-radius: 6px; border: 1px solid var(--ekdp-line); background: var(--ekdp-bg-secondary); display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden; }
:where(.ekdp-pet-panel) .pet-thumb canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; }
:where(.ekdp-pet-panel) .pet-lib-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
:where(.ekdp-pet-panel) .pet-lib-name { font-size: 12.5px; font-weight: 600; color: var(--ekdp-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ekdp-pet-panel) .pet-lib-meta { font-size: 11px; color: var(--ekdp-text-muted); font-variant-numeric: tabular-nums; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:where(.ekdp-pet-panel) .pet-lib-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
:where(.ekdp-pet-panel) .pet-hidden-input { display: none; }
@media (prefers-reduced-motion: reduce) {
  :where(.ekdp-pet-panel) .pet-quota-fill, :where(.ekdp-pet-panel) .pet-dropzone { transition: none; }
}
`;

/* -------------------------------------------------------------------------- */
/* Plugin Activation                                                          */
/* -------------------------------------------------------------------------- */

export async function activate(ctx) {
  let disposed = false;

  const activeTimeouts = new Set();
  const liveObjectUrls = new Set();
  const subscriptions = [];
  const registeredCommands = [];
  const panelRenderers = new Set();
  const previewCanvases = new Set();

  // Decoded offscreen canvas LRU cache keyed by blobId (max 2 full-res sheets).
  const decodedSheetCache = new Map();
  const loadingSheets = new Map();
  const viewCache = new Map();
  const activityById = new Map();
  const thumbnailCache = new Map();
  const thumbnailLoads = new Set();
  const thumbnailFailures = new Map();

  function releaseSheetCanvas(entry) {
    if (!entry || typeof entry !== "object") return;
    const canvas = entry.canvas;
    if (canvas && typeof canvas === "object" && typeof canvas.getContext === "function" && !canvas.isConnected) {
      canvas.width = 0;
      canvas.height = 0;
    }
    entry.canvas = null;
    entry.released = true;
  }

  function rememberDecodedSheet(entry) {
    if (!entry) return null;
    const existing = decodedSheetCache.get(entry.blobId);
    if (existing && existing !== entry) {
      releaseSheetCanvas(existing);
    }
    decodedSheetCache.delete(entry.blobId);
    decodedSheetCache.set(entry.blobId, entry);
    while (decodedSheetCache.size > DECODED_SHEET_CACHE_LIMIT) {
      const lruKey = decodedSheetCache.keys().next().value;
      const lruEntry = decodedSheetCache.get(lruKey);
      decodedSheetCache.delete(lruKey);
      releaseSheetCanvas(lruEntry);
      if (state.activeSource.blobId === lruKey) {
        state.activeSheetError = "";
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        void persistActiveSource();
      }
    }
    return entry;
  }

  function touchDecodedSheet(blobId) {
    const entry = decodedSheetCache.get(blobId);
    if (entry) {
      decodedSheetCache.delete(blobId);
      decodedSheetCache.set(blobId, entry);
    }
    return entry || null;
  }

  function releaseThumbnail(blobId) {
    const entry = thumbnailCache.get(blobId);
    if (!entry) return;
    thumbnailCache.delete(blobId);
    const canvas = entry.canvas;
    if (canvas && typeof canvas === "object" && typeof canvas.getContext === "function" && !canvas.isConnected) {
      canvas.width = 0;
      canvas.height = 0;
    }
    entry.canvas = null;
  }

  const MAX_THUMB_CONCURRENCY = 3;
  const thumbnailQueue = [];
  const thumbnailQueuedSet = new Set();
  const thumbnailEvictedIds = new Set();
  let thumbnailActiveCount = 0;

  function rememberThumbnail(blobId, canvas, width, height, origWidth = 0, origHeight = 0) {
    releaseThumbnail(blobId);
    thumbnailEvictedIds.delete(blobId);
    thumbnailCache.set(blobId, { canvas, width, height, origWidth, origHeight });
    while (thumbnailCache.size > THUMB_CACHE_LIMIT) {
      const oldestKey = thumbnailCache.keys().next().value;
      releaseThumbnail(oldestKey);
      if (oldestKey) {
        thumbnailEvictedIds.add(oldestKey);
      }
    }
  }

  function drainThumbnailQueue(refreshUI) {
    while (!disposed && thumbnailActiveCount < MAX_THUMB_CONCURRENCY && thumbnailQueue.length > 0) {
      const next = thumbnailQueue.shift();
      if (!next) break;
      const { blobId, onDone } = next;
      thumbnailQueuedSet.delete(blobId);
      if (thumbnailCache.has(blobId) || thumbnailLoads.has(blobId)) continue;
      const failures = thumbnailFailures.get(blobId) || 0;
      if (failures >= 3) continue;
      thumbnailActiveCount += 1;
      thumbnailLoads.add(blobId);
      void getSheetThumbnail(blobId)
        .then(entry => {
          if (disposed) return;
          if (entry?.canvas) {
            thumbnailFailures.delete(blobId);
          } else {
            thumbnailFailures.set(blobId, failures + 1);
          }
          if (typeof onDone === "function") onDone();
          else if (typeof refreshUI === "function") refreshUI();
        })
        .catch(() => {
          if (!disposed) {
            thumbnailFailures.set(blobId, failures + 1);
            if (typeof onDone === "function") onDone();
            else if (typeof refreshUI === "function") refreshUI();
          }
        })
        .finally(() => {
          thumbnailLoads.delete(blobId);
          thumbnailActiveCount = Math.max(0, thumbnailActiveCount - 1);
          if (!disposed) {
            drainThumbnailQueue(refreshUI);
          }
        });
    }
  }

  // 图集库列表按需异步生成缩略图：并发受 MAX_THUMB_CONCURRENCY 限制；
  // 达到缓存上限后被淘汰的条目不再在重绘中反复补载，彻底消除死循环；
  // 连续失败达上限后本轮会话不再重试。
  function ensureLibraryThumbnail(blobId, refreshUI, { allowEvicted = false } = {}) {
    if (!blobId || disposed || thumbnailLoads.has(blobId) || thumbnailCache.has(blobId) || thumbnailQueuedSet.has(blobId)) return;
    if (!allowEvicted && thumbnailEvictedIds.has(blobId)) return;
    const failures = thumbnailFailures.get(blobId) || 0;
    if (failures >= 3) return;
    if (allowEvicted) {
      thumbnailEvictedIds.delete(blobId);
    }
    thumbnailQueuedSet.add(blobId);
    thumbnailQueue.push({ blobId, onDone: refreshUI });
    drainThumbnailQueue(refreshUI);
  }

  // L1：单项「加载缩略图」走一次性队列——manualThumbIds 仅在加载在途时
  // 含该 ID（UI 显示「加载中」），settle（成功或失败）后立即移除。因此被
  // 淘汰的条目不会因这个集合在重绘中自动重载；用户再次点击仍可单次重载。
  // manualThumbIds 由 renderPanelSurface（同模块内函数声明提升）共享。
  function ensureManualThumbnail(manualThumbIds, blobId, refreshUI) {
    if (!blobId || disposed) return;
    if (thumbnailCache.has(blobId) || thumbnailLoads.has(blobId) || thumbnailQueuedSet.has(blobId)) return;
    thumbnailFailures.delete(blobId);
    thumbnailEvictedIds.delete(blobId);
    manualThumbIds.add(blobId);
    const settle = () => {
      manualThumbIds.delete(blobId);
      if (typeof refreshUI === "function") refreshUI();
      else notifyPanels();
    };
    thumbnailQueuedSet.add(blobId);
    thumbnailQueue.push({ blobId, onDone: settle });
    drainThumbnailQueue(refreshUI);
  }

  let panelHandle = null;
  let floatingHandle = null;
  let floatingSyncFn = null;
  let rafId = 0;
  let animTimer = null;
  let patrolTimer = null;
  const sessionSubscriptions = new Map();
  let linkingVisible = false;
  let activityDebounceTimer = null;
  let prioritizeSessionViews = false;
  let noticeTimer = null;
  let overrideTimer = null;
  let refreshSeq = 0;
  let latestSessions = [];
  const sessionSignatures = new Map();

  let systemReducedMotion = false;
  let reducedMotion = false;
  let motionMediaQuery = null;
  let onMotionChange = null;
  let interactSeq = 0;

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    motionMode: "auto",
    position: { x: null, y: null, dockSide: "right" },
    activeSource: { type: "builtin", blobId: "", variant: "classic" },
    sheetConfigs: {},
    blobs: [],
    blobTotalBytes: 0,
    blobQuotaBytes: BLOB_MAX_PLUGIN_BYTES,
    blobMaxCount: BLOB_MAX_COUNT,
    loadingBlobs: false,
    importing: false,
    activeSheetError: "",
    notice: null,
    panelPreviewAction: "",
    showAllAttention: false,
    sessions: {
      approvals: [],
      errors: [],
      running: [],
      scannedCount: 0,
      lastUpdatedMs: 0,
    },
    dismissedBubbleKey: "",
    tempOverride: null,
    tempBubble: null,
    dragging: false,
    snapping: false,
    facing: 1,
    patrolMode: "idle",
    patrolTargetX: null,
    patrolNextSwitchAt: Date.now() + 9000,
    calmSinceMs: Date.now(),
    animFrame: 0,
    lastFrameStepAt: 0,
    lastTickAt: 0,
    cockpitAvailable: true,
    deleteConfirmId: "",
  };

  function scheduleTimeout(fn, delayMs) {
    if (disposed) return null;
    const id = setTimeout(() => {
      activeTimeouts.delete(id);
      if (!disposed) fn();
    }, delayMs);
    activeTimeouts.add(id);
    return id;
  }

  function clearTrackedTimeout(id) {
    if (id === null || id === undefined) return;
    clearTimeout(id);
    activeTimeouts.delete(id);
  }

  function setNotice(tone, text) {
    clearTrackedTimeout(noticeTimer);
    state.notice = text ? { tone, text } : null;
    notifyPanels();
    if (text) {
      noticeTimer = scheduleTimeout(() => {
        noticeTimer = null;
        state.notice = null;
        notifyPanels();
      }, 6000);
    }
  }

  function notifyPanels() {
    if (disposed) return;
    for (const render of panelRenderers) {
      try { render(); } catch {}
    }
  }

  function notifyFloating() {
    if (disposed) return;
    try { floatingSyncFn?.(); } catch {}
  }

  function notifyAllUI() {
    notifyFloating();
    notifyPanels();
  }

  function getPetPixelSize() {
    return PET_SIZES[state.settings.size] || PET_SIZES.md;
  }

  function getViewportSize() {
    const w = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0
      ? window.innerWidth
      : 1280;
    const h = typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0
      ? window.innerHeight
      : 800;
    return { width: w, height: h };
  }

  function clampPosition(pos) {
    const size = getPetPixelSize();
    const vp = getViewportSize();
    const maxX = Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN);
    const maxY = Math.max(EDGE_MARGIN, vp.height - size - EDGE_MARGIN);
    let x = typeof pos?.x === "number" && Number.isFinite(pos.x)
      ? pos.x
      : Math.max(EDGE_MARGIN, vp.width - size - 24);
    let y = typeof pos?.y === "number" && Number.isFinite(pos.y)
      ? pos.y
      : Math.max(EDGE_MARGIN, vp.height - size - 96);

    const dockSide = pos?.dockSide === "left" || pos?.dockSide === "right" ? pos.dockSide : "free";
    if (state.settings.dockToEdge && dockSide === "left") {
      x = EDGE_MARGIN;
    } else if (state.settings.dockToEdge && dockSide === "right") {
      x = maxX;
    }
    return {
      x: clamp(Math.round(x), EDGE_MARGIN, maxX),
      y: clamp(Math.round(y), EDGE_MARGIN, maxY),
      dockSide,
    };
  }

  function getActiveSheetConfig(blobId) {
    if (!blobId) return null;
    const saved = state.sheetConfigs[blobId];
    const cached = touchDecodedSheet(blobId);
    if (saved) {
      const legacyFix = saved.userLockedSpec
        ? null
        : normalizeLegacySheetSpec(saved.spec, saved.cols, cached?.width, cached?.height);
      if (legacyFix) {
        const corrected = { ...saved, ...legacyFix };
        state.sheetConfigs[blobId] = corrected;
        void persistSheetConfigs();
        return inferSpriteGrid(cached?.width || 256, cached?.height || 288, corrected);
      }
      return inferSpriteGrid(cached?.width || 256, cached?.height || 288, saved);
    }
    if (cached) {
      return inferSpriteGrid(cached.width, cached.height);
    }
    return { spec: "codex-9", rows: 9, cols: CODEX_STANDARD_COLS, fps: 8, rowMap: null, name: "" };
  }

  function getCurrentAction() {
    if (state.dragging) return "drag";
    if (state.tempOverride && Date.now() < state.tempOverride.until) {
      return state.tempOverride.action;
    }
    if (state.tempOverride && Date.now() >= state.tempOverride.until) {
      state.tempOverride = null;
    }

    if (state.settings.linkSessions) {
      if (state.sessions.approvals.length > 0) return "approve";
      if (state.sessions.errors.length > 0) return "error";
      if (state.sessions.running.length > 0) return "work";
    }

    if (state.settings.patrolEnabled && !reducedMotion) {
      if (state.patrolMode === "walk") return "walk";
      if (state.patrolMode === "sleep") return "sleep";
    } else if (state.settings.patrolEnabled && reducedMotion && Date.now() - state.calmSinceMs > 60000) {
      return "sleep";
    }
    return "idle";
  }

  function getCurrentBubble() {
    const now = Date.now();
    if (state.tempBubble && now < state.tempBubble.until) {
      return {
        tone: state.tempBubble.tone || "neutral",
        text: state.tempBubble.text,
        sessionId: "",
        dismissible: false,
        key: "temp",
      };
    }
    if (state.tempBubble && now >= state.tempBubble.until) {
      state.tempBubble = null;
    }

    if (!state.settings.linkSessions) return null;

    if (state.sessions.approvals.length > 0) {
      const first = state.sessions.approvals[0];
      const count = state.sessions.approvals.length;
      const key = `approval:${state.sessions.approvals.map(a => a.key).join(",")}`;
      if (state.dismissedBubbleKey === key) return null;
      return {
        tone: "approve",
        text: count === 1 ? "1 个待审批 · 点击前往" : `${count} 个待审批 · 点击前往`,
        title: `${first.sessionTitle} · ${first.toolName}`,
        sessionId: first.sessionId,
        dismissible: true,
        key,
      };
    }

    if (state.sessions.errors.length > 0) {
      const first = state.sessions.errors[0];
      const count = state.sessions.errors.length;
      const key = `error:${state.sessions.errors.map(e => e.sessionId).join(",")}`;
      if (state.dismissedBubbleKey === key) return null;
      return {
        tone: "error",
        text: count === 1 ? "1 个会话异常 · 点击查看" : `${count} 个会话异常 · 点击查看`,
        title: `${first.sessionTitle} · ${first.reason}`,
        sessionId: first.sessionId,
        dismissible: true,
        key,
      };
    }

    return null;
  }

  function triggerTempAction(action, bubbleText = "", durationMs = 2000) {
    clearTrackedTimeout(overrideTimer);
    const until = Date.now() + durationMs;
    state.tempOverride = { action, until };
    if (bubbleText) {
      state.tempBubble = { text: bubbleText, tone: "neutral", until };
    }
    state.animFrame = 0;
    notifyAllUI();
    renderAllCanvases();
    overrideTimer = scheduleTimeout(() => {
      overrideTimer = null;
      if (state.tempOverride && Date.now() >= state.tempOverride.until) {
        state.tempOverride = null;
      }
      if (state.tempBubble && Date.now() >= state.tempBubble.until) {
        state.tempBubble = null;
      }
      notifyFloating();
      startAnimationLoop();
    }, durationMs + 40);
    startAnimationLoop();
  }

  /* ------------------------------------------------------------------------ */
  /* Storage Persistence & Blob Sprite Sheet Loading                          */
  /* ------------------------------------------------------------------------ */

  async function saveSettingKey(key, value) {
    if (!ctx?.storage?.set || disposed) return;
    try {
      await ctx.storage.set(key, value);
    } catch (cause) {
      ctx.log?.("warn", `保存配置 ${key} 失败：${errorText(cause)}`);
    }
  }

  async function persistPosition() {
    await saveSettingKey(STORAGE_KEYS.position, state.position);
  }

  async function persistActiveSource() {
    await saveSettingKey(STORAGE_KEYS.activeSource, state.activeSource);
  }

  function selectBuiltinPet(variant) {
    state.activeSource = { type: "builtin", blobId: "", variant: normalizeBuiltinVariant(variant) };
    state.activeSheetError = "";
    state.panelPreviewAction = "";
    void persistActiveSource();
    notifyAllUI();
    renderAllCanvases();
  }

  async function persistSheetConfigs() {
    await saveSettingKey(STORAGE_KEYS.sheetConfigs, state.sheetConfigs);
  }

  function syncReducedMotionFlag() {
    if (state.motionMode === "smooth") reducedMotion = false;
    else if (state.motionMode === "reduced") reducedMotion = true;
    else reducedMotion = systemReducedMotion;
  }

  async function toggleMotionMode() {
    const nextMode = reducedMotion ? "smooth" : "reduced";
    state.motionMode = nextMode;
    syncReducedMotionFlag();
    if (reducedMotion && state.patrolMode === "walk") {
      state.patrolMode = "idle";
    }
    await saveSettingKey(STORAGE_KEYS.motionMode, nextMode);
    if (disposed) return;
    notifyAllUI();
    startAnimationLoop();
  }

  function triggerPlayfulInteraction(doubleClick = false) {
    const cycle = [
      { action: "happy", phrases: ["摸摸头～状态满格！", "干得漂亮，继续加油！"] },
      { action: "wave", phrases: ["嗨～我在角落陪你写代码！", "随时叫我，一直在～"] },
      { action: "jump", phrases: ["跳一个给你打气！", "活力满满，冲鸭～"] },
      { action: "celebrate", phrases: ["今天节奏超棒！", "需要我帮你盯待审批吗？"] },
    ];
    const picked = doubleClick
      ? cycle[3]
      : cycle[interactSeq++ % cycle.length];
    const msg = state.sessions.running.length > 0
      ? `${state.sessions.running.length} 个对话正在专注推进～`
      : picked.phrases[Math.floor(Math.random() * picked.phrases.length)];
    triggerTempAction(picked.action, msg, doubleClick ? 2400 : 1900);
  }

  async function loadPersistedState() {
    if (!ctx?.storage?.get) return;
    const keys = [
      STORAGE_KEYS.visible,
      STORAGE_KEYS.size,
      STORAGE_KEYS.dockToEdge,
      STORAGE_KEYS.linkSessions,
      STORAGE_KEYS.patrolEnabled,
      STORAGE_KEYS.position,
      STORAGE_KEYS.activeSource,
      STORAGE_KEYS.sheetConfigs,
      STORAGE_KEYS.motionMode,
    ];
    const results = await Promise.all(
      keys.map(k => ctx.storage.get(k).catch(() => undefined)),
    );
    if (disposed) return;

    state.settings = normalizeSettings({
      visible: results[0],
      size: results[1],
      dockToEdge: results[2],
      linkSessions: results[3],
      patrolEnabled: results[4],
    });
    if (results[5] && typeof results[5] === "object") {
      state.position = clampPosition(results[5]);
    } else {
      state.position = clampPosition({});
    }
    if (results[6] && typeof results[6] === "object" && results[6].type === "blob" && typeof results[6].blobId === "string" && results[6].blobId) {
      state.activeSource = { type: "blob", blobId: results[6].blobId };
    } else {
      state.activeSource = { type: "builtin", blobId: "", variant: normalizeBuiltinVariant(results[6]?.variant) };
    }
    if (results[7] && typeof results[7] === "object" && !Array.isArray(results[7])) {
      state.sheetConfigs = { ...results[7] };
    }
    if (results[8] === "smooth" || results[8] === "reduced" || results[8] === "auto") {
      state.motionMode = results[8];
    }
    syncReducedMotionFlag();
  }

  async function decodeImageBlobToCanvas(blobId) {
    if (!blobId || disposed) return null;
    if (decodedSheetCache.has(blobId)) return decodedSheetCache.get(blobId);
    if (loadingSheets.has(blobId)) return loadingSheets.get(blobId);
    if (!ctx?.storage?.blobs?.get) return null;

    const promise = (async () => {
      const data = await ctx.storage.blobs.get(blobId);
      if (disposed) return null;
      const bytes = base64ToBytes(data.dataBase64);
      const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      liveObjectUrls.add(objectUrl);

      try {
        const img = await new Promise((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("图集图片解码失败，文件可能已损坏"));
          image.src = objectUrl;
        });
        if (disposed) return null;
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        if (w > MAX_SHEET_DIMENSION || h > MAX_SHEET_DIMENSION || w * h > MAX_SHEET_PIXELS) {
          throw new Error(
            `图集尺寸超限（${w}×${h}，上限 ${MAX_SHEET_DIMENSION}×${MAX_SHEET_DIMENSION} 或 ${MAX_SHEET_PIXELS} 像素）`,
          );
        }
        const targetDoc = typeof document !== "undefined" ? document : null;
        const offscreen = targetDoc ? targetDoc.createElement("canvas") : null;
        if (offscreen) {
          offscreen.width = w;
          offscreen.height = h;
          const offCtx = offscreen.getContext("2d");
          if (offCtx) {
            offCtx.drawImage(img, 0, 0, w, h);
          }
        }
        const entry = {
          blobId,
          canvas: offscreen || img,
          width: w,
          height: h,
          name: data.name || "",
          contentType: mimeType,
        };
        rememberDecodedSheet(entry);
        if (!state.sheetConfigs[blobId]) {
          state.sheetConfigs[blobId] = inferSpriteGrid(w, h);
          void persistSheetConfigs();
        }
        return entry;
      } finally {
        URL.revokeObjectURL(objectUrl);
        liveObjectUrls.delete(objectUrl);
      }
    })();

    loadingSheets.set(blobId, promise);
    try {
      const res = await promise;
      return res;
    } finally {
      loadingSheets.delete(blobId);
    }
  }

  async function ensureActiveSheetLoaded() {
    if (state.activeSource.type !== "blob" || !state.activeSource.blobId) {
      state.activeSheetError = "";
      return;
    }
    const blobId = state.activeSource.blobId;
    try {
      const entry = await decodeImageBlobToCanvas(blobId);
      if (disposed) return;
      if (!entry) throw new Error("无法加载精灵图集");
      state.activeSheetError = "";
    } catch (cause) {
      if (disposed) return;
      state.activeSheetError = errorText(cause);
      ctx.log?.("warn", `加载图集 ${blobId} 失败，回退内置小宠：${state.activeSheetError}`);
      // 解码失败（含超限拒绝）时回退内置小宠并持久化，避免每次刷新反复尝试同一损坏图集。
      if (state.activeSource.blobId === blobId) {
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        void persistActiveSource();
      }
    }
    notifyAllUI();
    renderAllCanvases();
  }

  async function refreshBlobList() {
    if (disposed || !ctx?.storage?.blobs?.list) return;
    state.loadingBlobs = true;
    notifyPanels();
    try {
      const result = await ctx.storage.blobs.list("");
      if (disposed) return;
      state.blobs = Array.isArray(result?.items) ? result.items : [];
      state.blobTotalBytes = Number(result?.totalBytes) || 0;
      state.blobQuotaBytes = Number(result?.quotaBytes) || BLOB_MAX_PLUGIN_BYTES;
      state.blobMaxCount = Number(result?.maxCount) || BLOB_MAX_COUNT;

      // If active blob was removed externally, fall back cleanly to built-in.
      const blobIdSet = new Set(state.blobs.map(b => b.id));
      if (state.activeSource.type === "blob" && state.activeSource.blobId && !blobIdSet.has(state.activeSource.blobId)) {
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        state.activeSheetError = "";
        void persistActiveSource();
      }
      let prunedConfig = false;
      for (const cfgId of Object.keys(state.sheetConfigs)) {
        if (!blobIdSet.has(cfgId)) {
          delete state.sheetConfigs[cfgId];
          const stale = decodedSheetCache.get(cfgId);
          decodedSheetCache.delete(cfgId);
          releaseSheetCanvas(stale);
          releaseThumbnail(cfgId);
          thumbnailFailures.delete(cfgId);
          prunedConfig = true;
        }
      }
      if (prunedConfig) {
        void persistSheetConfigs();
      }
    } catch (cause) {
      if (!disposed) {
        setNotice("error", `读取图集列表失败：${errorText(cause)}`);
      }
    } finally {
      if (!disposed) {
        state.loadingBlobs = false;
        notifyPanels();
      }
    }

    // Lazily pre-decode the active sheet only; other sheets decode on demand via thumbnails.
    if (!disposed && state.activeSource.type === "blob" && state.activeSource.blobId) {
      void ensureActiveSheetLoaded();
    }
  }

  async function probeImageBlobDimensions(blobId) {
    if (!blobId || disposed || !ctx?.storage?.blobs?.get) return null;
    const data = await ctx.storage.blobs.get(blobId);
    if (disposed) return null;
    const bytes = base64ToBytes(data.dataBase64);
    const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
    const blob = new Blob([bytes], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);
    liveObjectUrls.add(objectUrl);
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = "async";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("图集图片解码失败"));
        image.src = objectUrl;
      });
      if (disposed) return null;
      const w = Math.max(1, img.naturalWidth || img.width || 1);
      const h = Math.max(1, img.naturalHeight || img.height || 1);
      if (w > MAX_SHEET_DIMENSION || h > MAX_SHEET_DIMENSION || w * h > MAX_SHEET_PIXELS) return null;
      return { width: w, height: h };
    } finally {
      URL.revokeObjectURL(objectUrl);
      liveObjectUrls.delete(objectUrl);
    }
  }

  async function getSheetThumbnail(blobId) {
    const cached = thumbnailCache.get(blobId);
    if (cached && cached.canvas) return cached;
    if (!ctx?.storage?.blobs?.get) return null;

    const entry = await (async () => {
      const data = await ctx.storage.blobs.get(blobId);
      if (disposed) return null;
      const bytes = base64ToBytes(data.dataBase64);
      const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      liveObjectUrls.add(objectUrl);
      try {
        const img = await new Promise((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("缩略图解码失败"));
          image.src = objectUrl;
        });
        if (disposed) return null;
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        if (w > MAX_SHEET_DIMENSION || h > MAX_SHEET_DIMENSION || w * h > MAX_SHEET_PIXELS) return null;
        const scale = Math.min(1, THUMB_MAX_SIZE / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const targetDoc = typeof document !== "undefined" ? document : null;
        if (!targetDoc) return null;
        const canvas = targetDoc.createElement("canvas");
        canvas.width = tw;
        canvas.height = th;
        const c2d = canvas.getContext("2d");
        if (!c2d) return null;
        c2d.imageSmoothingEnabled = true;
        c2d.drawImage(img, 0, 0, tw, th);
        return { canvas, width: tw, height: th, origWidth: w, origHeight: h };
      } finally {
        URL.revokeObjectURL(objectUrl);
        liveObjectUrls.delete(objectUrl);
      }
    })().catch(() => null);
    if (!entry || disposed) return null;
    rememberThumbnail(blobId, entry.canvas, entry.width, entry.height, entry.origWidth || 0, entry.origHeight || 0);
    return entry;
  }

  async function importFiles(fileList) {
    if (disposed || !fileList || fileList.length === 0) return;
    if (!ctx?.storage?.blobs) {
      setNotice("error", "当前宿主未启用 Blob 二进制存储能力（storage:blob）。");
      return;
    }

    state.importing = true;
    notifyPanels();

    let importedImages = [];
    const errors = [];

    try {
      for (const file of Array.from(fileList)) {
        if (disposed) break;
        const ext = fileExtension(file.name);
        const isZip = ext === ".zip" || file.type === "application/zip" || file.type === "application/x-zip-compressed";

        if (isZip) {

          const buf = await file.arrayBuffer();
          if (disposed) break;
          const dataBase64 = bytesToBase64(new Uint8Array(buf));
          const res = await ctx.storage.blobs.importZip({
            dataBase64,
            prefix: "pet-pack/",
          });
          if (disposed) break;
          const items = Array.isArray(res?.items) ? res.items : [];
          const jsonBlobs = items.filter(isMetaJsonBlob);
          const imgBlobs = items.filter(isImageBlob);

          // Parse optional meta.json files in this ZIP import batch.
          const metaByDir = new Map();
          const metaByImageName = new Map();
          let fallbackMeta = null;

          for (const jb of jsonBlobs) {
            try {
              const rawBlob = await ctx.storage.blobs.get(jb.id);
              const text = new TextDecoder("utf-8").decode(base64ToBytes(rawBlob.dataBase64));
              const meta = parseMetaJson(text);
              if (!meta) continue;
              metaByDir.set(dirName(jb.name), meta);
              if (meta.image) {
                metaByImageName.set(baseName(meta.image).toLowerCase(), meta);
              }
              if (!fallbackMeta) fallbackMeta = meta;
            } catch {
              // ignore non-metadata JSON
            }
          }

          for (const imgMeta of imgBlobs) {
            const matchedMeta = metaByImageName.get(baseName(imgMeta.name).toLowerCase())
              || metaByDir.get(dirName(imgMeta.name))
              || fallbackMeta;
            const dims = await probeImageBlobDimensions(imgMeta.id).catch(() => null);
            if (!dims) {
              errors.push(`${baseName(imgMeta.name)} 解码失败或超过尺寸上限，已跳过`);
              continue;
            }
            state.sheetConfigs[imgMeta.id] = inferSpriteGrid(dims.width, dims.height, matchedMeta);
            importedImages.push(imgMeta);
          }
          if (imgBlobs.length === 0) {
            errors.push(`${file.name} 解包完成，但未发现 .webp/.png/.gif/.jpg 图集图片`);
          }
          continue;
        }

        const mimeType = IMAGE_EXT_TO_MIME[ext]
          || (ALLOWED_IMAGE_MIMES.has(String(file.type || "").toLowerCase()) ? file.type.toLowerCase() : "");
        if (!mimeType) {
          errors.push(`不支持的文件类型：${file.name}（仅支持 .zip / .webp / .png / .gif / .jpg）`);
          continue;
        }

        const buf = await file.arrayBuffer();
        if (disposed) break;
        const dataBase64 = bytesToBase64(new Uint8Array(buf));
        const meta = await ctx.storage.blobs.put({
          name: sanitizeBlobFileName(file.name, "pet-sheet/"),
          contentType: mimeType,
          dataBase64,
        });
        if (disposed) break;
        const dims = await probeImageBlobDimensions(meta.id).catch(() => null);
        if (!dims) {
          await ctx.storage.blobs.delete(meta.id).catch(() => {});
          errors.push(`${file.name} 解码失败或超过尺寸上限（${MAX_SHEET_DIMENSION}×${MAX_SHEET_DIMENSION} / ${MAX_SHEET_PIXELS} 像素），已拒绝导入`);
          continue;
        }
        state.sheetConfigs[meta.id] = inferSpriteGrid(dims.width, dims.height);
        importedImages.push(meta);
      }

      if (importedImages.length > 0 && !disposed) {
        const first = importedImages[0];
        state.activeSource = { type: "blob", blobId: first.id };
        state.activeSheetError = "";
        await Promise.all([persistSheetConfigs(), persistActiveSource()]);
      }
      if (!disposed) {
        await refreshBlobList();
        await ensureActiveSheetLoaded();
        if (errors.length > 0 && importedImages.length === 0) {
          setNotice("error", errors.join("；"));
        } else if (errors.length > 0) {
          setNotice("success", `已导入 ${importedImages.length} 张图集并启用（部分提示：${errors[0]}）`);
        } else if (importedImages.length > 0) {
          const cfg = getActiveSheetConfig(importedImages[0].id);
          const specText = cfg.spec === "codex-11" ? "Codex 11 行" : (cfg.spec === "codex-9" ? "Codex 9 行" : `${cfg.rows} 行`);
          setNotice("success", `已导入 ${importedImages.length} 张图集并启用（${specText} × ${cfg.cols} 帧）`);
          triggerTempAction("greet", "新形象已就位！", 2200);
        }
      }
    } catch (cause) {
      if (!disposed) {
        setNotice("error", `导入失败：${errorText(cause)}`);
      }
    } finally {
      if (!disposed) {
        state.importing = false;
        notifyAllUI();
      }
    }
  }

  async function deleteBlobItem(blobId) {
    if (!blobId || disposed || !ctx?.storage?.blobs?.delete) return;
    try {
      await ctx.storage.blobs.delete(blobId);
      if (disposed) return;
      const removed = decodedSheetCache.get(blobId);
      decodedSheetCache.delete(blobId);
      releaseSheetCanvas(removed);
      releaseThumbnail(blobId);
      thumbnailFailures.delete(blobId);
      delete state.sheetConfigs[blobId];
      state.deleteConfirmId = "";
      if (state.activeSource.type === "blob" && state.activeSource.blobId === blobId) {
        state.activeSource = { type: "builtin", blobId: "", variant: "classic" };
        state.activeSheetError = "";
        await persistActiveSource();
      }
      await persistSheetConfigs();
      await refreshBlobList();
      setNotice("success", "已删除图集并释放存储配额。");
      notifyAllUI();
      renderAllCanvases();
    } catch (cause) {
      if (!disposed) {
        setNotice("error", `删除图集失败：${errorText(cause)}`);
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Session & Cockpit Linkage                                                */
  /* ------------------------------------------------------------------------ */

  async function openSessionById(sessionId) {
    if (!sessionId || disposed) return;
    try {
      if (typeof ctx?.sessions?.open === "function") {
        try {
          await ctx.sessions.open(sessionId);
          return;
        } catch (cause) {
          if (cause?.code !== "PLUGIN_SESSION_UNAVAILABLE") throw cause;
        }
      }
      if (typeof ctx?.core?.request === "function") {
        await ctx.core.request("sessions.open", { id: sessionId });
      }
    } catch (cause) {
      setNotice("error", `跳转会话失败：${errorText(cause)}`);
    }
  }

  async function openCockpit() {
    if (disposed || !ctx?.commands?.invoke) {
      setNotice("error", "当前环境不支持调用跨插件命令。");
      return;
    }
    try {
      await ctx.commands.invoke(COCKPIT_COMMAND_OPEN);
    } catch (cause) {
      state.cockpitAvailable = false;
      setNotice("error", `未检测到已启用的「任务总览」插件（${errorText(cause)}）`);
      notifyPanels();
    }
  }

  function shouldFetchSessionView(session, nowMs) {
    if (session.archived) return false;
    const hint = activityById.get(session.id);
    const result = classifyPetSession(session, null, hint);
    if (result.approvals?.length || result.phase !== "idle") return true;
    if (hint && nowMs - hint.lastActivityMs < 5 * 60 * 1000) return true;
    const activeId = typeof ctx?.activeSessionId === "function" ? ctx.activeSessionId() : "";
    if (activeId && session.id === activeId) return true;
    return false;
  }

  async function refreshSessionStatus({ forceViews = false } = {}) {
    if (disposed || !state.settings.linkSessions || !ctx?.core?.request) return;
    syncSessionSubscriptions();
    const seq = ++refreshSeq;

    let rawSessions = [];
    try {
      const resp = await ctx.core.request("sessions.list", {});
      if (disposed || seq !== refreshSeq) return;
      rawSessions = normalizeListResponse(resp);
    } catch {
      return;
    }

    const nowMs = Date.now();
    latestSessions = rawSessions;
    const normalized = rawSessions.map(normalizeSessionItem).filter(Boolean);
    const liveIds = new Set(normalized.map(s => s.id));
    syncSessionSubscriptions();
    for (const id of viewCache.keys()) {
      if (!liveIds.has(id)) viewCache.delete(id);
    }
    for (const id of activityById.keys()) {
      if (!liveIds.has(id)) activityById.delete(id);
    }

    const forced = forceViews ? normalized.filter(session => {
      const view = viewCache.get(session.id)?.view;
      if (!view || session.archived) return false;
      const cachedSession = normalizeSessionItem({ ...view.session, id: session.id });
      const result = classifyPetSession(cachedSession, view);
      return Array.isArray(view.approvals) && view.approvals.some(approval => approval?.id)
        || result.approvals?.length || result.phase === "running" || result.phase === "background";
    }) : [];
    const forcedIds = new Set(forced.map(session => session.id));
    for (const session of normalized) {
      if (session.pendingCleared) activityById.get(session.id)?.pending.clear();
    }
    const candidates = [
      ...forced,
      ...normalized
        .filter(session => !forcedIds.has(session.id) && shouldFetchSessionView(session, nowMs))
        .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
        .slice(0, Math.max(0, MAX_VIEW_CANDIDATES - forced.length)),
    ];

    await Promise.all(
      candidates.map(async session => {
        const cached = viewCache.get(session.id);
        const hint = activityById.get(session.id);
        const hasFreshEvent = Boolean(hint && cached && hint.lastActivityMs > cached.fetchedAt);
        if (
          !forceViews
          && cached
          && !hasFreshEvent
          && cached.updatedAtMs === session.updatedAtMs
          && nowMs - cached.fetchedAt < VIEW_CACHE_TTL_MS
        ) {
          return;
        }
        const viewRevision = hint?.viewRevision || 0;
        try {
          const view = await ctx.core.request("sessions.view", { id: session.id });
          if (disposed || seq !== refreshSeq || viewRevision !== (activityById.get(session.id)?.viewRevision || 0)) return;
          viewCache.set(session.id, {
            view,
            fetchedAt: Date.now(),
            updatedAtMs: session.updatedAtMs,
          });
        } catch {
          // graceful fallback to list metadata
        }
      }),
    );

    if (disposed || seq !== refreshSeq) return;
    updateSummary();
  }

  function updateSummary() {
    const viewsById = new Map();
    for (const [sid, item] of viewCache.entries()) {
      if (item?.view) viewsById.set(sid, item.view);
    }

    const prevApprovals = state.sessions.approvals.length;
    const next = classifySessionSummary({ rawSessions: latestSessions, viewsById, activityById });
    state.sessions = {
      ...next,
      lastUpdatedMs: Date.now(),
    };

    if (next.approvals.length === 0 && next.errors.length === 0 && next.running.length === 0) {
      if (prevApprovals > 0) {
        state.dismissedBubbleKey = "";
        triggerTempAction("celebrate", "待审批已处理！", 1800);
      }
    } else {
      state.calmSinceMs = Date.now();
      state.patrolMode = "idle";
    }

    notifyAllUI();
    startAnimationLoop();
  }

  function sessionActivityHint(sessionId, now) {
    if (!activityById.has(sessionId)) {
      activityById.set(sessionId, { lastActivityMs: now, lastError: "", pending: new Map(), endedInteractions: new Set(), viewRevision: 0 });
    }
    const hint = activityById.get(sessionId);
    hint.lastActivityMs = now;
    return hint;
  }

  function invalidateSessionView(sessionId, hint) {
    viewCache.delete(sessionId);
    hint.viewRevision++;
  }

  function endSessionInteractions(sessionId, hint, interactionId) {
    if (interactionId) {
      hint.endedInteractions.add(interactionId);
      hint.pending.delete(interactionId);
    } else {
      const approvals = viewCache.get(sessionId)?.view?.approvals;
      for (const approval of Array.isArray(approvals) ? approvals : []) {
        if (approval?.id) hint.endedInteractions.add(approval.id);
      }
      for (const id of hint.pending.keys()) hint.endedInteractions.add(id);
      hint.pending.clear();
    }
    invalidateSessionView(sessionId, hint);
  }

  function finishSessionTurn(sessionId, hint, now, reason) {
    endSessionInteractions(sessionId, hint);
    hint.turnEndedMs = now;
    hint.lastError = reason;
  }

  function handleActivityEvent(event) {
    if (!canLinkSessions() || !event || typeof event !== "object") return;
    const now = Date.now();
    if (event.session?.id) {
      const session = { ...event.session, phase: firstNonEmptyString(event.session.phase, event.phase) };
      const sid = session.id;
      const latestTurn = Array.isArray(event.turns) ? event.turns.at(-1) : null;
      const turnStartedMs = parseTimestampMs(latestTurn?.started_at ?? latestTurn?.startedAt);
      const turnEndedMs = parseTimestampMs(latestTurn?.ended_at ?? latestTurn?.endedAt);
      const signature = JSON.stringify([
        sid, session.title, session.phase, session.status, session.activity, session.busy, session.main_turn_active,
        session.pending_interaction, session.last_turn_reason, event.turnsError, turnStartedMs, turnEndedMs,
        Array.isArray(event.approvals) ? event.approvals.map(item => [item?.id, item?.toolName]) : null,
      ]);
      if (signature === sessionSignatures.get(sid)) return;
      sessionSignatures.set(sid, signature);

      const hint = sessionActivityHint(sid, now);
      const previous = latestSessions.find(item => item.id === sid);
      const oldView = viewCache.get(sid)?.view;
      const current = normalizeSessionItem(session);
      // Core 0.2.16 publishes snapshots on session:<id> and can leave status stale after a turn.
      const turnsError = firstNonEmptyString(event.turnsError);
      const newError = turnsError && turnsError !== hint.viewError;
      const explicitIdle = !current.busy && !current.mainTurnActive && (current.activity === "idle" || current.status === "idle");
      const stopped = explicitIdle && !current.hasPendingInteraction && !event.approvals?.length
        && (turnEndedMs > (hint.turnEndedMs || 0) || previous?.busy || previous?.main_turn_active);
      if (current.mainTurnActive && turnStartedMs > (hint.turnStartedMs || 0) && turnStartedMs > (hint.turnEndedMs || 0)) {
        hint.turnStartedMs = turnStartedMs;
        hint.turnEndedMs = 0;
        hint.lastError = "";
        hint.ignoredTurnsError = hint.viewError;
        hint.endedInteractions.clear();
      }
      hint.viewError = turnsError;
      if (stopped || newError) {
        finishSessionTurn(sid, hint, now, firstNonEmptyString(turnsError, latestTurn?.error?.message, latestTurn?.error?.code));
        scheduleSessionRefresh();
      } else if (current.pendingCleared && (oldView?.approvals?.length || hint.pending.size)) {
        endSessionInteractions(sid, hint);
        scheduleSessionRefresh();
      } else {
        if (Array.isArray(event.approvals)) hint.pending.clear();
        viewCache.set(sid, { view: event, fetchedAt: now, updatedAtMs: current.updatedAtMs });
      }
      latestSessions = [...latestSessions.filter(item => item.id !== sid), session];
      updateSummary();
      return;
    }
    const sessionId = firstNonEmptyString(event.session_id, event.sessionId);
    const type = firstNonEmptyString(event.type);
    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    if (!sessionId || !["turn.started", "turn.ended", "turns.failed", "interaction.pending", "interaction.ended"].includes(type)) return;

    const hint = sessionActivityHint(sessionId, now);
    if (type === "turn.started") {
      hint.turnStartedMs = now;
      hint.turnEndedMs = 0;
      hint.lastError = "";
      hint.ignoredTurnsError = hint.viewError;
      hint.endedInteractions.clear();
    } else if (type === "turn.ended" || type === "turns.failed") {
      const reason = type === "turns.failed"
        ? (payload.code ? `回合异常（${payload.code}）` : "回合异常中断")
        : (payload.state === "failed" ? (payload.errorCode ? `回合失败（${payload.errorCode}）` : "回合执行失败") : "");
      finishSessionTurn(sessionId, hint, now, reason);
      updateSummary();
    } else if (type === "interaction.pending" && payload.interactionId) {
      const id = String(payload.interactionId);
      if (!hint.endedInteractions.has(id)) {
        hint.pending.set(id, { toolName: payload.toolName || "待审批操作" });
      }
    } else if (type === "interaction.ended") {
      const id = firstNonEmptyString(payload.interactionId);
      endSessionInteractions(sessionId, hint, id);
      latestSessions = latestSessions.map(session => {
        if (session.id !== sessionId) return session;
        const pending = parsePendingInteraction(session.pending_interaction, session.pendingInteraction);
        return !id || !pending.id || pending.id === id ? { ...session, pending_interaction: "none" } : session;
      });
      updateSummary();
    }

    scheduleSessionRefresh(type === "interaction.pending" || type === "interaction.ended");
  }

  /* ------------------------------------------------------------------------ */
  /* Animation Loop (Respects prefers-reduced-motion & Hidden State)          */
  /* ------------------------------------------------------------------------ */

  let floatingCanvas = null;
  let floatingScheme = "light";

  function drawPetOnCanvas(canvas, cssSize, action, scheme) {
    if (!canvas || !canvas.isConnected) return;
    const dpr = Math.max(1, Math.min(2, typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1));
    const targetW = Math.round(cssSize * dpr);
    const targetH = Math.round(cssSize * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${cssSize}px`;
      canvas.style.height = `${cssSize}px`;
    }
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    if (state.activeSource.type === "blob" && state.activeSource.blobId) {
      const sheet = touchDecodedSheet(state.activeSource.blobId);
      if (sheet?.canvas) {
        const cfg = getActiveSheetConfig(state.activeSource.blobId);
        drawSpriteFrame(ctx2d, targetW, targetH, sheet.canvas, {
          action,
          frame: state.animFrame,
          facing: state.facing,
          config: cfg,
          reducedMotion,
          trimFrames: sheet.trimFrames || 0,
        });
        return;
      }
    }

    drawBuiltinPet(ctx2d, targetW, targetH, {
      action,
      frame: state.animFrame,
      facing: state.facing,
      reducedMotion,
      scheme,
      variant: state.activeSource.variant,
    });
  }

  function getFloatingDisplayAction() {
    const live = getCurrentAction();
    if (state.dragging || live === "approve" || live === "error") return live;
    if (state.tempOverride && Date.now() < state.tempOverride.until) return live;
    if (state.panelPreviewAction) return state.panelPreviewAction;
    return live;
  }

  function resolveAnimationFps(action) {
    if (state.activeSource.type === "blob" && state.activeSource.blobId) {
      return clamp(getActiveSheetConfig(state.activeSource.blobId)?.fps || 8, 1, 24);
    }
    const kind = normalizeBuiltinAction(action, state.facing).kind;
    if (kind === "run" || kind === "jump" || kind === "happy" || kind === "wave") return 7;
    if (kind === "approve" || kind === "error" || kind === "work" || kind === "review" || kind === "look") return 5;
    if (kind === "sleep") return 2;
    return 3;
  }

  function renderAllCanvases() {
    if (disposed) return;
    const floatingAction = getFloatingDisplayAction();
    const previewAction = state.panelPreviewAction || getCurrentAction();
    if (floatingCanvas && state.settings.visible) {
      drawPetOnCanvas(floatingCanvas, getPetPixelSize(), floatingAction, floatingScheme);
    }
    for (const item of previewCanvases) {
      if (!item.canvas.isConnected) continue;
      drawPetOnCanvas(item.canvas, item.size, previewAction, item.getScheme());
    }
  }

  function stepPatrol(now, dtSec) {
    if (reducedMotion || state.dragging || !state.settings.visible || !state.settings.patrolEnabled) {
      if (state.patrolMode === "walk") state.patrolMode = "idle";
      return false;
    }
    if (state.settings.linkSessions && (
      state.sessions.approvals.length > 0
      || state.sessions.errors.length > 0
      || state.sessions.running.length > 0
    )) {
      state.patrolMode = "idle";
      return false;
    }
    if (state.tempOverride && now < state.tempOverride.until) return false;

    const size = getPetPixelSize();
    const vp = getViewportSize();
    const maxX = Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN);

    if (now >= state.patrolNextSwitchAt) {
      const calmAge = now - state.calmSinceMs;
      if (state.patrolMode === "walk") {
        state.patrolMode = "idle";
        state.patrolTargetX = null;
        state.patrolNextSwitchAt = now + 7000 + Math.floor(Math.random() * 6000);
        if (state.settings.dockToEdge && state.position.dockSide !== "free") {
          state.position = clampPosition(state.position);
          return true;
        }
      } else if (calmAge > 45000 && state.patrolMode !== "sleep" && Math.random() < 0.45) {
        state.patrolMode = "sleep";
        state.patrolNextSwitchAt = now + 14000 + Math.floor(Math.random() * 8000);
      } else if (state.patrolMode === "sleep") {
        state.patrolMode = "idle";
        state.patrolNextSwitchAt = now + 6000;
      } else {
        // Pick a modest nearby horizontal patrol target without drifting across chat center
        const span = state.settings.dockToEdge ? 42 : 96;
        let anchorX = state.position.x;
        if (state.settings.dockToEdge && state.position.dockSide === "right") {
          anchorX = maxX;
          state.patrolTargetX = state.position.x > maxX - 10 ? Math.max(EDGE_MARGIN, maxX - span) : maxX;
        } else if (state.settings.dockToEdge && state.position.dockSide === "left") {
          anchorX = EDGE_MARGIN;
          state.patrolTargetX = state.position.x < EDGE_MARGIN + 10 ? Math.min(maxX, EDGE_MARGIN + span) : EDGE_MARGIN;
        } else {
          const delta = (Math.random() < 0.5 ? -1 : 1) * (36 + Math.random() * span);
          state.patrolTargetX = clamp(Math.round(anchorX + delta), EDGE_MARGIN, maxX);
        }
        if (Math.abs(state.patrolTargetX - state.position.x) >= 12) {
          state.patrolMode = "walk";
          state.facing = state.patrolTargetX < state.position.x ? -1 : 1;
          state.patrolNextSwitchAt = now + 4500;
        } else {
          state.patrolNextSwitchAt = now + 6000;
        }
      }
    }

    if (state.patrolMode === "walk" && typeof state.patrolTargetX === "number") {
      const diff = state.patrolTargetX - state.position.x;
      if (Math.abs(diff) <= 1.5) {
        state.position.x = Math.round(state.patrolTargetX);
        state.patrolMode = "idle";
        state.patrolTargetX = null;
        state.patrolNextSwitchAt = now + 7000 + Math.floor(Math.random() * 5000);
        return true;
      }
      const speed = 26;
      const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dtSec);
      state.position.x = clamp(state.position.x + step, EDGE_MARGIN, maxX);
      state.facing = diff < 0 ? -1 : 1;
      return true;
    }

    return false;
  }

  function stopAnimationLoop() {
    clearTrackedTimeout(animTimer);
    animTimer = null;
    clearTrackedTimeout(patrolTimer);
    patrolTimer = null;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function startAnimationLoop() {
    stopAnimationLoop();
    if (disposed) return;

    const hasVisibleSurface = () => {
      if (globalThis.document?.visibilityState === "hidden") return false;
      return Boolean((state.settings.visible && floatingCanvas?.isConnected) || [...previewCanvases].some(
        item => item.visible && item.canvas.isConnected,
      ));
    };
    if (!hasVisibleSurface()) return;
    renderAllCanvases();
    if (reducedMotion) return;

    const needsWalkRaf = () => Boolean(
      state.settings.visible
      && floatingCanvas?.isConnected
      && state.settings.patrolEnabled
      && !state.panelPreviewAction
      && state.patrolMode === "walk",
    );

    const schedulePatrolWake = () => {
      clearTrackedTimeout(patrolTimer);
      patrolTimer = null;
      if (!state.settings.patrolEnabled || !floatingCanvas?.isConnected || !state.settings.visible || state.dragging || state.panelPreviewAction) {
        return;
      }
      const delay = Math.max(250, Math.min(30000, state.patrolNextSwitchAt - Date.now()));
      patrolTimer = scheduleTimeout(() => {
        patrolTimer = null;
        if (disposed || !hasVisibleSurface() || reducedMotion) return;
        const moved = stepPatrol(Date.now(), 0.05);
        if (moved) notifyFloating();
        renderAllCanvases();
        startAnimationLoop();
      }, delay);
    };

    const scheduleFrameStep = () => {
      clearTrackedTimeout(animTimer);
      animTimer = null;
      if (disposed || !hasVisibleSurface() || reducedMotion) return;
      const activeAction = state.panelPreviewAction || getFloatingDisplayAction();
      const fps = resolveAnimationFps(activeAction);
      const frameIntervalMs = Math.max(42, Math.round(1000 / fps));
      animTimer = scheduleTimeout(() => {
        animTimer = null;
        if (disposed || !hasVisibleSurface() || reducedMotion) return;
        state.animFrame = (state.animFrame + 1) % 1024;
        renderAllCanvases();
        if (needsWalkRaf()) {
          startAnimationLoop();
        } else {
          scheduleFrameStep();
        }
      }, frameIntervalMs);
    };

    if (needsWalkRaf()) {
      state.lastTickAt = performance.now();
      state.lastFrameStepAt = state.lastTickAt;

      const tick = now => {
        if (disposed) return;
        rafId = 0;
        if (!hasVisibleSurface() || reducedMotion) return;

        const dtSec = clamp((now - state.lastTickAt) / 1000, 0, 0.1);
        state.lastTickAt = now;

        const moved = stepPatrol(Date.now(), dtSec);
        if (moved) notifyFloating();

        const fps = resolveAnimationFps(state.panelPreviewAction || getFloatingDisplayAction());
        const frameIntervalMs = 1000 / fps;
        if (now - state.lastFrameStepAt >= frameIntervalMs) {
          state.lastFrameStepAt = now;
          state.animFrame = (state.animFrame + 1) % 1024;
          renderAllCanvases();
        }

        if (needsWalkRaf()) {
          rafId = requestAnimationFrame(tick);
        } else {
          renderAllCanvases();
          scheduleFrameStep();
          schedulePatrolWake();
        }
      };

      rafId = requestAnimationFrame(tick);
      return;
    }

    scheduleFrameStep();
    schedulePatrolWake();
  }

  /* ------------------------------------------------------------------------ */
  /* Setting Mutators                                                         */
  /* ------------------------------------------------------------------------ */

  async function updateSettings(patch) {
    const prevLink = state.settings.linkSessions;
    const prevVisible = state.settings.visible;
    const next = normalizeSettings({ ...state.settings, ...patch });
    state.settings = next;
    state.position = clampPosition(state.position);

    const writes = [];
    for (const [k, v] of Object.entries(patch || {})) {
      if (k in STORAGE_KEYS) {
        writes.push(saveSettingKey(STORAGE_KEYS[k], next[k]));
      }
    }
    await Promise.all(writes);
    if (disposed) return;

    if (prevLink && !next.linkSessions) {
      state.sessions = { approvals: [], errors: [], running: [], scannedCount: 0, lastUpdatedMs: 0 };
    }
    syncSessionVisibility();
    if (!prevVisible && next.visible) {
      void ensureActiveSheetLoaded();
      triggerTempAction("greet", "我回来啦～", 1800);
    }

    notifyAllUI();
    startAnimationLoop();
  }

  function cycleSize() {
    const order = ["sm", "md", "lg"];
    const idx = order.indexOf(state.settings.size);
    const nextSize = order[(idx + 1) % order.length];
    void updateSettings({ size: nextSize });
  }

  function resetPetPosition() {
    state.position = clampPosition({ x: null, y: null, dockSide: "right" });
    state.snapping = true;
    notifyFloating();
    void persistPosition();
    scheduleTimeout(() => {
      state.snapping = false;
      notifyFloating();
    }, 240);
  }

  /* ------------------------------------------------------------------------ */
  /* Floating Pet Surface (ui:floating)                                       */
  /* ------------------------------------------------------------------------ */

  function renderFloatingPet(element) {
    const doc = element.ownerDocument || document;
    const win = doc.defaultView || globalThis;
    // Ensure the runtime slot wrapper never intercepts clicks outside the pet.
    element.style.pointerEvents = "none";
    element.style.position = "fixed";
    element.style.inset = "0";
    element.style.zIndex = "9020";

    const host = doc.createElement("div");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;";
    host.classList.add("ekdp-pet-floating");
    const style = doc.createElement("style");
    style.textContent = FLOATING_CSS;

    const stage = doc.createElement("div");
    stage.className = "pet-stage";

    const bubbleEl = doc.createElement("div");
    bubbleEl.className = "pet-bubble";

    const bubbleMain = doc.createElement("button");
    bubbleMain.type = "button";
    bubbleMain.className = "pet-bubble-main";

    const bubblePulse = doc.createElement("span");
    bubblePulse.className = "pet-bubble-pulse";
    bubblePulse.setAttribute("aria-hidden", "true");

    const bubbleText = doc.createElement("span");
    bubbleText.className = "pet-bubble-text";

    bubbleMain.append(bubblePulse, bubbleText);

    const bubbleClose = doc.createElement("button");
    bubbleClose.type = "button";
    bubbleClose.className = "pet-bubble-close";
    bubbleClose.setAttribute("aria-label", "暂时关闭提示气泡");
    bubbleClose.append(svgIcon(doc, CLOSE_ICON_PATH, 12));

    bubbleEl.append(bubbleMain, bubbleClose);

    const bodyBtn = doc.createElement("button");
    bodyBtn.type = "button";
    bodyBtn.className = "pet-body-btn";

    const canvas = doc.createElement("canvas");
    canvas.className = "pet-canvas";

    const statusDot = doc.createElement("span");
    statusDot.className = "pet-status-dot";
    statusDot.setAttribute("aria-hidden", "true");

    bodyBtn.append(canvas, statusDot);

    const miniBar = el(doc, "div", { class: "pet-mini-bar", role: "toolbar", "aria-label": "桌面宠物快捷操作" }, [
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "图集",
        title: "打开桌面宠物图集与设置面板",
        onClick: e => {
          e.stopPropagation();
          panelHandle?.open?.();
          void refreshBlobList();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "尺寸",
        title: "切换宠物显示尺寸（小 / 中 / 大）",
        onClick: e => {
          e.stopPropagation();
          cycleSize();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "隐藏",
        title: "暂时隐藏桌面宠物（可通过命令或右侧面板唤出）",
        onClick: e => {
          e.stopPropagation();
          void updateSettings({ visible: false });
        },
      }),
    ]);

    stage.append(bubbleEl, bodyBtn, miniBar);
    host.append(style, stage);
    element.replaceChildren(host);

    floatingCanvas = canvas;

    const stopTheme = observeHostTheme(ctx, host, scheme => {
      floatingScheme = scheme;
      host.setAttribute("data-scheme", scheme);
      renderAllCanvases();
    });

    let activeBubble = null;
    bubbleMain.addEventListener("click", e => {
      e.stopPropagation();
      if (activeBubble?.sessionId) {
        void openSessionById(activeBubble.sessionId);
      }
    });
    bubbleClose.addEventListener("click", e => {
      e.stopPropagation();
      if (activeBubble?.key) {
        state.dismissedBubbleKey = activeBubble.key;
        syncFloating();
      }
    });

    // Drag & Double-click interaction
    let dragState = null;
    let lastClickAt = 0;

    const onPointerMove = e => {
      if (!dragState || e.pointerId !== dragState.pointerId || disposed) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) >= 5) {
        dragState.moved = true;
        state.dragging = true;
        state.snapping = false;
        state.patrolMode = "idle";
      }
      if (dragState.moved) {
        const size = getPetPixelSize();
        const vp = getViewportSize();
        const nextX = clamp(dragState.originX + dx, EDGE_MARGIN, Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN));
        const nextY = clamp(dragState.originY + dy, EDGE_MARGIN, Math.max(EDGE_MARGIN, vp.height - size - EDGE_MARGIN));
        if (Math.abs(nextX - state.position.x) > 1) {
          state.facing = nextX < state.position.x ? -1 : 1;
        }
        state.position = { x: Math.round(nextX), y: Math.round(nextY), dockSide: "free" };
        syncFloating();
        renderAllCanvases();
      }
    };

    const finishDrag = e => {
      if (!dragState || (e && e.pointerId !== dragState.pointerId)) return;
      const wasMoved = dragState.moved;
      try { bodyBtn.releasePointerCapture?.(dragState.pointerId); } catch {}
      dragState = null;
      win.removeEventListener?.("pointermove", onPointerMove);
      win.removeEventListener?.("pointerup", finishDrag);
      win.removeEventListener?.("pointercancel", finishDrag);

      if (wasMoved) {
        state.dragging = false;
        const size = getPetPixelSize();
        const vp = getViewportSize();
        if (state.settings.dockToEdge) {
          const centerX = state.position.x + size / 2;
          const dockSide = centerX < vp.width / 2 ? "left" : "right";
          state.snapping = true;
          state.position = clampPosition({ x: state.position.x, y: state.position.y, dockSide });
          state.facing = dockSide === "left" ? 1 : -1;
          scheduleTimeout(() => {
            state.snapping = false;
            syncFloating();
          }, 240);
        } else {
          state.position = clampPosition({ ...state.position, dockSide: "free" });
        }
        void persistPosition();
        syncFloating();
        renderAllCanvases();
        return;
      }

      // Single click triggers immediate playful reaction (or opens urgent session); double-click celebrates.
      const now = Date.now();
      if (now - lastClickAt <= 320) {
        lastClickAt = 0;
        triggerPlayfulInteraction(true);
      } else {
        lastClickAt = now;
        const bubble = getCurrentBubble();
        if (bubble?.sessionId) {
          void openSessionById(bubble.sessionId);
        } else {
          triggerPlayfulInteraction(false);
        }
      }
    };

    bodyBtn.addEventListener("pointerdown", e => {
      if (e.button !== 0 || disposed) return;
      e.preventDefault();
      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originX: state.position.x,
        originY: state.position.y,
        moved: false,
      };
      try { bodyBtn.setPointerCapture?.(e.pointerId); } catch {}
      win.addEventListener?.("pointermove", onPointerMove);
      win.addEventListener?.("pointerup", finishDrag);
      win.addEventListener?.("pointercancel", finishDrag);
    });

    bodyBtn.addEventListener("keydown", e => {
      if (disposed) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const bubble = getCurrentBubble();
        if (bubble?.sessionId) {
          void openSessionById(bubble.sessionId);
        } else {
          triggerTempAction("happy", "收到互动！", 1800);
        }
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const step = e.shiftKey ? 32 : 12;
        const dx = e.key === "ArrowLeft" ? -step : (e.key === "ArrowRight" ? step : 0);
        const dy = e.key === "ArrowUp" ? -step : (e.key === "ArrowDown" ? step : 0);
        state.position = clampPosition({
          x: state.position.x + dx,
          y: state.position.y + dy,
          dockSide: "free",
        });
        void persistPosition();
        syncFloating();
      }
    });

    function syncFloating() {
      if (disposed) return;
      const size = getPetPixelSize();
      const vp = getViewportSize();
      const x = Math.round(state.position.x ?? (vp.width - size - 24));
      const y = Math.round(state.position.y ?? (vp.height - size - 96));

      stage.classList.toggle("is-hidden", !state.settings.visible);
      stage.classList.toggle("is-dragging", state.dragging);
      stage.classList.toggle("is-snapping", state.snapping && !state.dragging && !reducedMotion);
      stage.style.transform = `translate3d(${x}px, ${y}px, 0)`;

      bodyBtn.classList.toggle("is-dragging", state.dragging);
      bodyBtn.style.width = `${size}px`;
      bodyBtn.style.height = `${size}px`;

      const action = getFloatingDisplayAction();
      const actionText = ACTION_LABELS[action] || "待机";
      const approvalCount = state.sessions.approvals.length;
      bodyBtn.setAttribute(
        "aria-label",
        approvalCount > 0
          ? `桌面宠物：${approvalCount} 个待审批，点击或按回车跳转对话，可拖拽移动`
          : `桌面宠物（${actionText}），单击互动，拖拽可移动位置`,
      );
      bodyBtn.title = approvalCount > 0
        ? `${approvalCount} 个待审批 · 点击前往对话`
        : `桌面宠物 · ${actionText}（单击互动 / 拖拽移动）`;

      statusDot.className = "pet-status-dot";
      if (state.settings.linkSessions) {
        if (state.sessions.approvals.length > 0) statusDot.classList.add("is-approve");
        else if (state.sessions.errors.length > 0) statusDot.classList.add("is-error");
        else if (state.sessions.running.length > 0) statusDot.classList.add("is-work");
      }

      activeBubble = getCurrentBubble();
      const nearTop = y < 68;
      const nearBottom = y + size > vp.height - 54;
      const onLeftHalf = x + size / 2 < vp.width / 2;

      const bubbleIsBelow = Boolean(activeBubble && nearTop);
      const bubbleIsAbove = Boolean(activeBubble && !nearTop);
      const wantsMiniAbove = nearBottom && !nearTop;
      const miniCollidesWithBubble = Boolean(activeBubble) && (
        (bubbleIsAbove && wantsMiniAbove) || (bubbleIsBelow && !wantsMiniAbove)
      );

      miniBar.classList.toggle("pos-above", !miniCollidesWithBubble && wantsMiniAbove);
      miniBar.classList.toggle("pos-side-right", miniCollidesWithBubble && onLeftHalf);
      miniBar.classList.toggle("pos-side-left", miniCollidesWithBubble && !onLeftHalf);

      if (activeBubble) {
        bubbleEl.className = `pet-bubble is-visible ${onLeftHalf ? "align-left" : "align-right"}${nearTop ? " pos-below" : ""}${activeBubble.tone === "approve" ? " is-approve" : (activeBubble.tone === "error" ? " is-error" : "")}`;
        bubbleMain.classList.toggle("is-clickable", Boolean(activeBubble.sessionId));
        bubbleMain.title = activeBubble.title || activeBubble.text;
        bubbleText.textContent = activeBubble.text;
        bubblePulse.style.display = (activeBubble.tone === "approve" || activeBubble.tone === "error") ? "inline-block" : "none";
        bubbleClose.style.display = activeBubble.dismissible ? "inline-flex" : "none";
      } else {
        bubbleEl.className = "pet-bubble";
      }
    }

    floatingSyncFn = syncFloating;
    syncFloating();
    renderAllCanvases();

    return () => {
      win.removeEventListener?.("pointermove", onPointerMove);
      win.removeEventListener?.("pointerup", finishDrag);
      win.removeEventListener?.("pointercancel", finishDrag);
      stopTheme();
      if (floatingSyncFn === syncFloating) floatingSyncFn = null;
      if (floatingCanvas === canvas) floatingCanvas = null;
      syncSessionVisibility();
      startAnimationLoop();
      host.remove();
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Right Panel Surface (ui:right-panel + ui:entry)                          */
  /* ------------------------------------------------------------------------ */

  function renderRightPanel(element) {
    const doc = element.ownerDocument || document;
    const host = doc.createElement("div");
    host.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%;";
    host.classList.add("ekdp-pet-panel");
    const style = doc.createElement("style");
    style.textContent = PANEL_CSS;

    const panel = doc.createElement("div");
    panel.className = "pet-panel ekdp-p-root";

    const headEl = doc.createElement("header");
    headEl.className = "pet-head";

    const bodyEl = doc.createElement("div");
    bodyEl.className = "pet-body";

    const noticeSlot = doc.createElement("div");
    const previewCard = doc.createElement("section");
    previewCard.className = "pet-card ekdp-p-card";
    const behaviorCard = doc.createElement("section");
    behaviorCard.className = "pet-card ekdp-p-card";
    const libraryCard = doc.createElement("section");
    libraryCard.className = "pet-card ekdp-p-card";

    // Persistent preview canvas so rAF updates smoothly without recreating the canvas on every state draw.
    const previewCanvas = doc.createElement("canvas");
    previewCanvas.className = "pet-preview-canvas";
    let panelScheme = ctx.ui?.theme?.()?.scheme === "dark" ? "dark" : "light";
    const previewEntry = { canvas: previewCanvas, size: 64, getScheme: () => panelScheme };
    previewCanvases.add(previewEntry);

    // Persistent hidden file input for importing .zip/.webp/.png/.gif/.jpg
    const fileInput = el(doc, "input", {
      type: "file",
      class: "pet-hidden-input",
      multiple: true,
      accept: ".zip,.webp,.png,.gif,.jpg,.jpeg,image/webp,image/png,image/gif,image/jpeg,application/zip",
      onChange: e => {
        const files = e.target?.files;
        if (files && files.length > 0) {
          void importFiles(files);
        }
        if (e.target) e.target.value = "";
      },
    });

    bodyEl.append(noticeSlot, previewCard, behaviorCard, libraryCard, fileInput);
    panel.append(headEl, bodyEl);
    host.append(style, panel);
    element.replaceChildren(host);

    let lastLibraryRenderKey = "";
    // L1：第 25 项起的非启用图集不再自动补载（缓存上限 24），提供显式按需
    // 加载入口：单项「加载缩略图」按钮 + 「加载更多缩略图」分批入口。
    // batchThumbLoadedIds 记录分批入口已派发的条目，防止缓存淘汰后被反复补载。
    const manualThumbIds = new Set();
    const batchThumbLoadedIds = new Set();
    const MANUAL_THUMB_BATCH = 6;

    function buildThumbCanvas(blobId, variant = "classic") {
      const c = doc.createElement("canvas");
      const dpr = Math.max(1, Math.min(2, typeof window !== "undefined" ? (window.devicePixelRatio || 1) : 1));
      c.width = Math.round(34 * dpr);
      c.height = Math.round(34 * dpr);
      c.style.width = "34px";
      c.style.height = "34px";
      const c2d = c.getContext("2d");
      if (!c2d) return c;
      if (!blobId) {
        drawBuiltinPet(c2d, c.width, c.height, { action: "idle", frame: 0, facing: 1, reducedMotion: true, scheme: panelScheme, variant });
      } else {
        const thumb = thumbnailCache.get(blobId);
        if (thumb?.canvas) {
          c2d.imageSmoothingEnabled = true;
          c2d.drawImage(thumb.canvas, 0, 0, c.width, c.height);
        }
      }
      return c;
    }

    function draw() {
      if (disposed || !panel.isConnected) return;

      const currentAction = getCurrentAction();
      const moodText = ACTION_LABELS[currentAction] || "待机";
      const moodBadgeClass = currentAction === "approve"
        ? "is-warn"
        : (currentAction === "error" ? "is-danger" : (currentAction === "work" ? "is-accent" : "is-success"));

      headEl.replaceChildren(
        el(doc, "div", { class: "pet-head-left" }, [
          el(doc, "span", { class: "pet-head-icon" }, [svgIcon(doc, SMILE_ICON_PATH, 15)]),
          el(doc, "h2", { class: "pet-title", text: "桌面宠物" }),
          el(doc, "span", {
            class: `pet-badge ${state.settings.visible ? moodBadgeClass : ""}`,
            text: state.settings.visible ? moodText : "已隐藏",
          }),
        ]),
        el(doc, "div", { class: "pet-head-actions" }, [
          el(doc, "button", {
            type: "button",
            class: `pet-btn is-xs ${state.settings.visible ? "" : "is-primary"}`,
            onClick: () => void updateSettings({ visible: !state.settings.visible }),
          }, [
            svgIcon(doc, state.settings.visible ? EYE_OFF_ICON_PATH : EYE_ICON_PATH, 13),
            state.settings.visible ? "隐藏" : "唤出",
          ]),
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            text: "重置位置",
            title: "将悬浮小宠恢复到窗口右下角",
            onClick: () => resetPetPosition(),
          }),
        ]),
      );

      // Notice banner
      if (state.notice) {
        noticeSlot.replaceChildren(
          el(doc, "div", {
            class: `pet-notice ${state.notice.tone === "error" ? "is-error" : (state.notice.tone === "success" ? "is-success" : "")}`,
            role: state.notice.tone === "error" ? "alert" : "status",
          }, [
            el(doc, "span", { text: state.notice.text }),
            el(doc, "button", {
              type: "button",
              class: "pet-btn is-xs is-ghost",
              "aria-label": "关闭提示",
              onClick: () => setNotice("", ""),
            }, [svgIcon(doc, CLOSE_ICON_PATH, 12)]),
          ]),
        );
      } else {
        noticeSlot.replaceChildren();
      }

      // Preview & action test card
      const activeBlob = state.activeSource.type === "blob"
        ? state.blobs.find(b => b.id === state.activeSource.blobId)
        : null;
      const activeCfg = activeBlob ? getActiveSheetConfig(activeBlob.id) : null;
      const activeThumb = activeBlob ? thumbnailCache.get(activeBlob.id) : null;
  const activeVariant = normalizeBuiltinVariant(state.activeSource.variant);
  const activeBuiltin = BUILTIN_PETS.find(pet => pet.id === activeVariant) || BUILTIN_PETS[0];
  const activeLabel = activeBlob
    ? (activeCfg?.name || baseName(activeBlob.name))
    : `${activeBuiltin.name} · 内置形象`;
  const activeDesc = activeBlob && activeCfg
    ? `${activeCfg.spec === "codex-11" ? "11 行扩展图包" : (activeCfg.spec === "codex-9" ? "9 行标准图包" : `自定义 ${activeCfg.rows} 行`)} · ${activeCfg.cols} 帧/行 · ${activeCfg.fps} FPS${activeThumb?.origWidth ? ` · ${activeThumb.origWidth}×${activeThumb.origHeight}` : ""}`
    : `${activeBuiltin.description} · 自动适配深浅色主题`;

      const actionKeys = activeCfg
        ? ((activeCfg.spec === "codex-11" || activeCfg.rows >= 11) ? CODEX_11_ROWS : CODEX_9_ROWS)
        : [...CODEX_9_ROWS, "sleep"];

      const activePreviewLabel = state.panelPreviewAction
        ? (ACTION_LABELS[state.panelPreviewAction] || state.panelPreviewAction)
        : "";

      previewCard.replaceChildren(
        el(doc, "div", { class: "pet-card-head" }, [
          el(doc, "h3", { class: "pet-card-title", text: "当前形象与动作预览" }),
          el(doc, "button", {
            type: "button",
            class: `pet-motion-toggle${reducedMotion ? "" : " is-smooth"}`,
            "aria-pressed": String(!reducedMotion),
            title: reducedMotion ? "当前为静态省电模式，点击开启流畅动画" : "当前为流畅动画模式，点击切换静态省电",
            onClick: () => void toggleMotionMode(),
          }, [
            el(doc, "span", { class: "pet-motion-dot", "aria-hidden": "true" }),
            reducedMotion ? "省电静态" : "流畅动画",
          ]),
        ]),
        el(doc, "div", { class: "pet-preview-row" }, [
          el(doc, "div", { class: "pet-preview-box" }, [previewCanvas]),
          el(doc, "div", { class: "pet-preview-meta" }, [
            el(doc, "div", { class: "pet-preview-name", text: activeLabel, title: activeLabel }),
            el(doc, "div", { class: "pet-sub", text: activeDesc }),
            state.activeSheetError
              ? el(doc, "div", { class: "pet-sub", style: "color:var(--ekdp-danger)", text: `已回退内置小宠：${state.activeSheetError}` })
              : null,
            el(doc, "div", { class: "pet-chip-row", style: "margin-top:2px" }, [
              el(doc, "button", {
                type: "button",
                class: "pet-btn is-xs",
                onClick: () => {
                  state.panelPreviewAction = "";
                  triggerPlayfulInteraction(false);
                },
              }, [svgIcon(doc, SPARKLE_ICON_PATH, 12), "互动一下"]),
              activeBlob
                ? el(doc, "button", {
                    type: "button",
                    class: "pet-btn is-xs is-ghost",
                    text: "切回内置小宠",
                    onClick: () => selectBuiltinPet(state.activeSource.variant),
                  })
                : null,
            ]),
          ]),
        ]),
        el(doc, "div", { class: "pet-preview-hint" }, [
          el(doc, "span", {
            text: activePreviewLabel
              ? `正在演示「${activePreviewLabel}」${state.settings.visible ? "（已同步到悬浮小宠）" : ""}`
              : "点下面任意动作立即预览（关闭面板后自动恢复实时状态）：",
          }),
        ]),
        el(doc, "div", { class: "pet-chip-row" }, [
          el(doc, "button", {
            type: "button",
            class: `pet-chip${state.panelPreviewAction === "" ? " is-active" : ""}`,
            "aria-pressed": String(state.panelPreviewAction === ""),
            text: "跟随实时",
            onClick: () => {
              state.panelPreviewAction = "";
              draw();
              notifyFloating();
              startAnimationLoop();
            },
          }),
          ...actionKeys.map(act => el(doc, "button", {
            type: "button",
            class: `pet-chip${state.panelPreviewAction === act ? " is-active" : ""}`,
            "aria-pressed": String(state.panelPreviewAction === act),
            text: ACTION_LABELS[act] || act,
            onClick: () => {
              state.panelPreviewAction = act;
              state.animFrame = 0;
              if (act === "run-left") state.facing = -1;
              else if (act === "run-right") state.facing = 1;
              if (reducedMotion) {
                state.motionMode = "smooth";
                syncReducedMotionFlag();
                void saveSettingKey(STORAGE_KEYS.motionMode, "smooth");
              }
              draw();
              notifyFloating();
              startAnimationLoop();
            },
          })),
        ]),
      );

      // Behavior & session linkage card
      const sessionBarChildren = [
        el(doc, "div", { class: "pet-session-metrics" }, [
          el(doc, "span", {
            class: `pet-badge ${state.sessions.approvals.length > 0 ? "is-warn" : ""}`,
            text: `待审批 ${state.sessions.approvals.length}`,
          }),
          el(doc, "span", {
            class: `pet-badge ${state.sessions.errors.length > 0 ? "is-danger" : ""}`,
            text: `异常 ${state.sessions.errors.length}`,
          }),
          el(doc, "span", {
            class: `pet-badge ${state.sessions.running.length > 0 ? "is-accent" : ""}`,
            text: `运行中 ${state.sessions.running.length}`,
          }),
        ]),
      ];

      const sessionActionBtns = [];
      const approvalItems = state.sessions.approvals;
      const errorItems = state.sessions.errors;
      const totalAttention = approvalItems.length + errorItems.length;

      if (approvalItems.length > 0) {
        const firstApproval = approvalItems[0];
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-primary",
            text: `前往待确认：${firstApproval.sessionTitle.slice(0, 14)}`,
            onClick: () => void openSessionById(firstApproval.sessionId),
          }),
        );
      }
      if (errorItems.length > 0) {
        const firstErr = errorItems[0];
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-danger",
            text: `查看异常对话：${firstErr.sessionTitle.slice(0, 14)}`,
            onClick: () => void openSessionById(firstErr.sessionId),
          }),
        );
      }
      if (totalAttention > 1) {
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs",
            text: state.showAllAttention ? "收起全部" : `查看全部 ${totalAttention} 条`,
            onClick: () => {
              state.showAllAttention = !state.showAllAttention;
              draw();
            },
          }),
        );
      }
      sessionActionBtns.push(
        el(doc, "button", {
          type: "button",
          class: "pet-btn is-xs",
          title: "打开「任务总览」查看所有对话",
          onClick: () => void openCockpit(),
        }, [svgIcon(doc, ACTIVITY_ICON_PATH, 12), "打开任务总览"]),
      );
      if (state.settings.linkSessions) {
        sessionActionBtns.push(
          el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            title: "立即刷新对话状态",
            onClick: () => void refreshSessionStatus({ forceViews: true }),
          }, [svgIcon(doc, REFRESH_ICON_PATH, 12), "刷新"]),
        );
      }
      sessionBarChildren.push(el(doc, "div", { class: "pet-session-actions" }, sessionActionBtns));
      if (totalAttention > 1 && state.showAllAttention) {
        const attentionRows = [
          ...approvalItems.map(item => el(doc, "button", {
            type: "button",
            class: "pet-session-row",
            title: `前往待确认对话：${item.sessionTitle}`,
            onClick: () => void openSessionById(item.sessionId),
          }, [
            el(doc, "span", { class: "pet-badge is-warn", text: "待确认" }),
            el(doc, "span", { class: "pet-session-row-title", text: item.sessionTitle }),
          ])),
          ...errorItems.map(item => el(doc, "button", {
            type: "button",
            class: "pet-session-row",
            title: `查看异常对话：${item.sessionTitle}`,
            onClick: () => void openSessionById(item.sessionId),
          }, [
            el(doc, "span", { class: "pet-badge is-danger", text: "异常" }),
            el(doc, "span", { class: "pet-session-row-title", text: item.sessionTitle }),
          ])),
        ];
        sessionBarChildren.push(el(doc, "div", { class: "pet-session-list" }, attentionRows));
      }

      const makeSwitchRow = (label, checked, onToggle) => el(doc, "div", { class: "pet-pref-row" }, [
        el(doc, "span", { text: label }),
        el(doc, "button", {
          type: "button",
          role: "switch",
          "aria-checked": String(checked),
          "aria-label": label,
          class: `pet-switch${checked ? " is-on" : ""}`,
          onClick: onToggle,
        }, [el(doc, "span", { class: "pet-switch-thumb", "aria-hidden": "true" })]),
      ]);

      const sizeChoices = [
        { value: "sm", label: "小" },
        { value: "md", label: "中" },
        { value: "lg", label: "大" },
      ];

      behaviorCard.replaceChildren(
        el(doc, "div", { class: "pet-card-head" }, [
          el(doc, "h3", { class: "pet-card-title", text: "状态联动与快捷设置" }),
          ctx.ui?.openSettings ? el(doc, "button", {
            type: "button",
            class: "pet-btn is-xs is-ghost",
            text: "更多设置",
            onClick: () => void ctx.ui.openSettings("plugins"),
          }) : null,
        ]),
        el(doc, "div", { class: "pet-session-bar" }, sessionBarChildren),
        el(doc, "div", { class: "pet-quick-prefs" }, [
          el(doc, "div", { class: "pet-pref-row" }, [
            el(doc, "span", { text: "显示尺寸" }),
            el(doc, "div", { class: "pet-seg", role: "group", "aria-label": "宠物显示尺寸" }, sizeChoices.map(opt => el(doc, "button", {
              type: "button",
              class: `pet-seg-btn${state.settings.size === opt.value ? " is-active" : ""}`,
              "aria-pressed": String(state.settings.size === opt.value),
              text: opt.label,
              onClick: () => void updateSettings({ size: opt.value }),
            }))),
          ]),
          makeSwitchRow("拖拽后自动贴边停靠", state.settings.dockToEdge, () => void updateSettings({ dockToEdge: !state.settings.dockToEdge })),
          makeSwitchRow("跟着对话状态做表情", state.settings.linkSessions, () => void updateSettings({ linkSessions: !state.settings.linkSessions })),
          makeSwitchRow("空闲时轻缓巡逻与打盹", state.settings.patrolEnabled, () => void updateSettings({ patrolEnabled: !state.settings.patrolEnabled })),
        ]),
      );

      // Sprite sheet import, quota & library card
      const quotaRatio = state.blobQuotaBytes > 0
        ? clamp((state.blobTotalBytes / state.blobQuotaBytes) * 100, 0, 100)
        : 0;
      const quotaTone = quotaRatio >= 95 ? "is-danger" : (quotaRatio >= 80 ? "is-warn" : "");

      const dropzone = el(doc, "div", {
        class: "pet-dropzone",
        role: "button",
        tabindex: "0",
        "aria-label": "选择或拖入自定义宠物图片或 ZIP 图包",
        onClick: () => {
          if (!state.importing) fileInput.click();
        },
        onKeydown: e => {
          if ((e.key === "Enter" || e.key === " ") && !state.importing) {
            e.preventDefault();
            fileInput.click();
          }
        },
        onDragover: e => {
          e.preventDefault();
          dropzone.classList.add("is-dragover");
        },
        onDragleave: () => {
          dropzone.classList.remove("is-dragover");
        },
        onDrop: e => {
          e.preventDefault();
          dropzone.classList.remove("is-dragover");
          if (!state.importing && e.dataTransfer?.files?.length) {
            void importFiles(e.dataTransfer.files);
          }
        },
      }, [
        svgIcon(doc, UPLOAD_ICON_PATH, 18),
        el(doc, "div", {
          class: "pet-dropzone-title",
          text: state.importing ? "正在导入并解析形象…" : "导入自定义形象（支持 zip / png / webp / gif）",
        }),
        el(doc, "div", {
          class: "pet-dropzone-sub",
          text: "兼容网上常见的像素宠物图包，拖进来自动识别（单图 ≤ 8 MB）",
        }),
      ]);

      // Active custom sheet grid tuning controls
      let tuningNode = null;
      const activeDims = activeThumb?.origWidth
        ? { width: activeThumb.origWidth, height: activeThumb.origHeight }
        : (activeCfg && (activeCfg.spec === "codex-9" || activeCfg.spec === "codex-11")
          ? { width: activeCfg.cols * 192, height: activeCfg.rows * 208 }
          : null);
      if (activeBlob && activeCfg) {
        const updateSheetCfg = patch => {
          const base = getActiveSheetConfig(activeBlob.id);
          const next = { ...base, ...patch };
          if ("spec" in patch || "rows" in patch) {
            next.userLockedSpec = true;
          }
          if (patch.spec === "codex-9") {
            next.rows = 9;
            if (activeDims) next.cols = inferColsForRows(activeDims.width, activeDims.height, 9);
          } else if (patch.spec === "codex-11") {
            next.rows = 11;
            if (activeDims) next.cols = inferColsForRows(activeDims.width, activeDims.height, 11);
          }
          next.rows = clampInt(next.rows, 1, 24, 9);
          next.cols = clampInt(next.cols, 1, 32, 4);
          next.fps = clampInt(next.fps, 1, 24, 8);
          state.sheetConfigs[activeBlob.id] = next;
          void persistSheetConfigs();
          notifyPanels();
          renderAllCanvases();
        };

        tuningNode = el(doc, "div", { class: "pet-grid-form" }, [
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "图包规格（通常自动识别，无需改动）" }),
            el(doc, "select", {
              class: "pet-select",
              value: activeCfg.spec,
              onChange: e => updateSheetCfg({ spec: e.target.value }),
            }, [
              el(doc, "option", { value: "codex-9", text: "9 行标准图包", selected: activeCfg.spec === "codex-9" }),
              el(doc, "option", { value: "codex-11", text: "11 行扩展图包", selected: activeCfg.spec === "codex-11" }),
              el(doc, "option", { value: "custom", text: "自定义行列", selected: activeCfg.spec === "custom" }),
            ]),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "行数（动作行）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "24",
              value: String(activeCfg.rows),
              onChange: e => {
                const rows = clampInt(e.target.value, 1, 24, activeCfg.rows);
                const spec = rows === 9 ? "codex-9" : (rows === 11 ? "codex-11" : "custom");
                updateSheetCfg({ spec, rows });
              },
            }),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "列数（每行帧数）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "32",
              value: String(activeCfg.cols),
              onChange: e => updateSheetCfg({ cols: clampInt(e.target.value, 1, 32, activeCfg.cols) }),
            }),
          ]),
          el(doc, "div", { class: "pet-field" }, [
            el(doc, "label", { text: "播放帧率（FPS）" }),
            el(doc, "input", {
              type: "number",
              class: "pet-input",
              min: "1",
              max: "24",
              value: String(activeCfg.fps),
              onChange: e => updateSheetCfg({ fps: clampInt(e.target.value, 1, 24, activeCfg.fps) }),
            }),
          ]),
          activeDims
            ? el(doc, "div", { style: "grid-column:1 / -1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:2px" }, [
                el(doc, "span", {
                  class: "pet-sub",
                  text: `原图 ${activeDims.width}×${activeDims.height} · 单帧约 ${Math.round(activeDims.width / activeCfg.cols)}×${Math.round(activeDims.height / activeCfg.rows)} px`,
                }),
                el(doc, "button", {
                  type: "button",
                  class: "pet-btn is-xs is-ghost",
                  text: "自动识别行列",
                  onClick: () => {
                    const auto = inferSpriteGrid(activeDims.width, activeDims.height);
                    updateSheetCfg({ spec: auto.spec, rows: auto.rows, cols: auto.cols, fps: auto.fps });
                  },
                }),
              ])
            : null,
        ]);
      }

      const imageBlobs = state.blobs.filter(isImageBlob);
      // L1：分批入口只统计「从未加载过且未被淘汰」的条目。被 LRU 淘汰的
      // 条目绝不进入分批派发（否则停止点击后淘汰→补载→再淘汰永不收敛），
      // 用户对空白卡片仍可用单项「加载缩略图」单次手动重载。
      // manualThumbIds 是一次性队列（settle 后移除），只表示在途单项加载。
      const neverLoadedBlobs = imageBlobs.filter(b =>
        !thumbnailCache.has(b.id)
        && !thumbnailEvictedIds.has(b.id)
        && !manualThumbIds.has(b.id)
        && !batchThumbLoadedIds.has(b.id));
      const libraryRenderKey = JSON.stringify({
        loading: state.loadingBlobs,
        importing: state.importing,
        total: state.blobTotalBytes,
        quota: state.blobQuotaBytes,
        active: state.activeSource,
        confirm: state.deleteConfirmId,
        scheme: panelScheme,
        thumbs: imageBlobs.map(b => [b.id, b.size, Boolean(thumbnailCache.get(b.id)), state.sheetConfigs[b.id] || null]),
        manualThumbs: manualThumbIds.size,
      });
      const focusedEl = host.contains(doc.activeElement) ? doc.activeElement : null;
      const editingLibraryControl = Boolean(
        focusedEl
        && libraryCard.contains(focusedEl)
        && (focusedEl.tagName === "INPUT" || focusedEl.tagName === "SELECT"),
      );
      if (libraryRenderKey !== lastLibraryRenderKey && !editingLibraryControl) {
        lastLibraryRenderKey = libraryRenderKey;
        const libItems = [
          ...BUILTIN_PETS.map(builtin => {
            const isActive = state.activeSource.type === "builtin" && activeVariant === builtin.id;
            return el(doc, "div", {
              class: `pet-lib-item${isActive ? " is-active" : ""}`,
            }, [
              el(doc, "div", { class: "pet-thumb" }, [buildThumbCanvas("", builtin.id)]),
              el(doc, "div", { class: "pet-lib-info" }, [
                el(doc, "div", { class: "pet-lib-name", text: builtin.name }),
                el(doc, "div", { class: "pet-lib-meta", text: `${builtin.description} · 不占图集配额` }),
              ]),
              el(doc, "div", { class: "pet-lib-actions" }, [
                isActive
                  ? el(doc, "span", { class: "pet-badge is-accent", text: "使用中" })
                  : el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs",
                      text: "启用",
                      onClick: () => selectBuiltinPet(builtin.id),
                    }),
              ]),
            ]);
          }),
          ...imageBlobs.map((item, idx) => {
            const isActive = state.activeSource.type === "blob" && state.activeSource.blobId === item.id;
            const cfg = getActiveSheetConfig(item.id);
            // 前批（THUMB_CACHE_LIMIT 内）与启用中才自动补载；manualThumbIds
            // 是一次性队列，仅用于单项按需加载在途时的 UI 状态，不参与自动
            // 补载判断，避免被淘汰条目在重绘中无限重载。
            if (isActive || idx < THUMB_CACHE_LIMIT) {
              ensureLibraryThumbnail(item.id, draw, { allowEvicted: isActive });
            }
            const thumbEntry = thumbnailCache.get(item.id);
            const thumbLoaded = Boolean(thumbEntry);
            const specBadge = cfg.spec === "codex-11" ? "11 行" : (cfg.spec === "codex-9" ? "9 行" : `${cfg.rows} 行`);
            const dims = thumbEntry?.origWidth ? ` · ${thumbEntry.origWidth}×${thumbEntry.origHeight}` : "";
            const confirmingDelete = state.deleteConfirmId === item.id;

            return el(doc, "div", {
              class: `pet-lib-item${isActive ? " is-active" : ""}`,
            }, [
              el(doc, "div", { class: "pet-thumb" }, [buildThumbCanvas(item.id)]),
              el(doc, "div", { class: "pet-lib-info" }, [
                el(doc, "div", {
                  class: "pet-lib-name",
                  text: cfg.name || baseName(item.name),
                  title: item.name,
                }),
                el(doc, "div", {
                  class: "pet-lib-meta",
                  text: `${specBadge} × ${cfg.cols} 帧 · ${formatBytes(item.size)}${dims}`,
                }),
              ]),
              el(doc, "div", { class: "pet-lib-actions" }, [
                isActive
                  ? el(doc, "span", { class: "pet-badge is-accent", text: "使用中" })
                  : (!thumbLoaded
                    ? el(doc, "button", {
                        type: "button",
                        class: "pet-btn is-xs is-ghost",
                        title: "按需加载该图集缩略图",
                        text: manualThumbIds.has(item.id) ? "加载中" : "加载缩略图",
                        onClick: () => {
                          ensureManualThumbnail(manualThumbIds, item.id, draw);
                          draw();
                        },
                      })
                    : null),
                el(doc, "button", {
                  type: "button",
                  class: "pet-btn is-xs",
                  text: "启用",
                  onClick: () => {
                    state.activeSource = { type: "blob", blobId: item.id };
                    state.activeSheetError = "";
                    void persistActiveSource();
                    void ensureActiveSheetLoaded();
                    notifyAllUI();
                    renderAllCanvases();
                  },
                }),
                confirmingDelete
                  ? el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs is-danger",
                      text: "确认删",
                      onClick: () => void deleteBlobItem(item.id),
                    })
                  : el(doc, "button", {
                      type: "button",
                      class: "pet-btn is-xs is-ghost",
                      title: "删除图集",
                      "aria-label": `删除图集 ${baseName(item.name)}`,
                      onClick: () => {
                        state.deleteConfirmId = item.id;
                        draw();
                        scheduleTimeout(() => {
                          if (state.deleteConfirmId === item.id) {
                            state.deleteConfirmId = "";
                            notifyPanels();
                          }
                        }, 4000);
                      },
                    }, [svgIcon(doc, TRASH_ICON_PATH, 13)]),
              ]),
            ]);
          }),
          neverLoadedBlobs.length > 0
            ? el(doc, "div", { class: "pet-lib-item", style: "justify-content:center" }, [
                el(doc, "button", {
                  type: "button",
                  class: "pet-btn is-xs is-ghost",
                  title: `分批加载剩余 ${neverLoadedBlobs.length} 张缩略图（每批 ${MANUAL_THUMB_BATCH} 张，受加载并发限制）`,
                  text: `加载更多缩略图（剩余 ${neverLoadedBlobs.length}）`,
                  onClick: () => {
                    for (const blob of neverLoadedBlobs.splice(0, MANUAL_THUMB_BATCH)) {
                      batchThumbLoadedIds.add(blob.id);
                      ensureLibraryThumbnail(blob.id, draw, { allowEvicted: false });
                    }
                    draw();
                  },
                }),
              ])
            : null,
        ];

        libraryCard.replaceChildren(...[
          el(doc, "div", { class: "pet-card-head" }, [
            el(doc, "h3", { class: "pet-card-title", text: "选择宠物形象" }),
            el(doc, "button", {
              type: "button",
              class: "pet-btn is-xs is-ghost",
              disabled: state.loadingBlobs,
              title: "刷新形象列表",
              onClick: () => void refreshBlobList(),
            }, [svgIcon(doc, REFRESH_ICON_PATH, 12), state.loadingBlobs ? "读取中" : "刷新"]),
          ]),
          el(doc, "div", { class: "pet-quota" }, [
            el(doc, "div", { class: "pet-quota-top" }, [
              el(doc, "span", { text: `存储配额 ${formatBytes(state.blobTotalBytes)} / ${formatBytes(state.blobQuotaBytes)}` }),
              el(doc, "span", { text: `${state.blobs.length} / ${state.blobMaxCount} 项` }),
            ]),
            el(doc, "div", { class: "pet-quota-track" }, [
              el(doc, "div", {
                class: `pet-quota-fill ${quotaTone}`,
                style: `width:${quotaRatio.toFixed(1)}%`,
              }),
            ]),
          ]),
          dropzone,
          tuningNode,
          el(doc, "div", { class: "pet-lib-list" }, libItems),
        ].filter(Boolean));
      }

      renderAllCanvases();
    }

    previewEntry.visible = Boolean(host.isConnected && !host.closest?.("[hidden]"));
    const visibility = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
      previewEntry.visible = Boolean(entry?.isIntersecting);
      if (!previewEntry.visible && state.panelPreviewAction && previewCanvases.size <= 1) {
        state.panelPreviewAction = "";
        notifyFloating();
      }
      startAnimationLoop();
    }) : null;
    visibility?.observe(host);
    panelRenderers.add(draw);
    const stopTheme = observeHostTheme(ctx, host, scheme => {
      panelScheme = scheme;
      host.setAttribute("data-scheme", scheme);
      draw();
    });
    startAnimationLoop();

    return () => {
      visibility?.disconnect();
      panelRenderers.delete(draw);
      previewCanvases.delete(previewEntry);
      if (previewCanvases.size === 0 && state.panelPreviewAction) {
        state.panelPreviewAction = "";
        notifyFloating();
      }
      stopTheme();
      host.remove();
      if (!state.settings.visible && previewCanvases.size === 0) {
        stopAnimationLoop();
      } else {
        startAnimationLoop();
      }
    };
  }

  /* ------------------------------------------------------------------------ */
  /* Startup Wiring                                                           */
  /* ------------------------------------------------------------------------ */

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    try {
      motionMediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      systemReducedMotion = Boolean(motionMediaQuery.matches);
      syncReducedMotionFlag();
      onMotionChange = e => {
        if (disposed) return;
        systemReducedMotion = Boolean(e.matches);
        syncReducedMotionFlag();
        if (reducedMotion && state.patrolMode === "walk") {
          state.patrolMode = "idle";
        }
        startAnimationLoop();
        notifyAllUI();
      };
      motionMediaQuery.addEventListener?.("change", onMotionChange);
    } catch {
      systemReducedMotion = false;
      syncReducedMotionFlag();
    }
  }

  const onWindowResize = () => {
    if (disposed) return;
    state.position = clampPosition(state.position);
    notifyFloating();
  };

  const onWindowFocus = () => {
    if (disposed || state.dragging || !ctx?.storage?.get) return;
    // Pick up changes saved from the plugin declarative settings page without disturbing drag/position.
    const settingKeys = [
      STORAGE_KEYS.visible,
      STORAGE_KEYS.size,
      STORAGE_KEYS.dockToEdge,
      STORAGE_KEYS.linkSessions,
      STORAGE_KEYS.patrolEnabled,
      STORAGE_KEYS.motionMode,
    ];
    void Promise.all(settingKeys.map(k => ctx.storage.get(k).catch(() => undefined))).then(vals => {
      if (disposed) return;
      const prevLink = state.settings.linkSessions;
      state.settings = normalizeSettings({
        visible: vals[0],
        size: vals[1],
        dockToEdge: vals[2],
        linkSessions: vals[3],
        patrolEnabled: vals[4],
      });
      if (vals[5] === "smooth" || vals[5] === "reduced" || vals[5] === "auto") {
        state.motionMode = vals[5];
      }
      syncReducedMotionFlag();
      if (reducedMotion && state.patrolMode === "walk") {
        state.patrolMode = "idle";
      }
      state.position = clampPosition(state.position);
      if (prevLink !== state.settings.linkSessions || linkingVisible !== canLinkSessions()) syncSessionVisibility();
      notifyAllUI();
      startAnimationLoop();
    });
  };

  if (typeof window !== "undefined") {
    window.addEventListener("resize", onWindowResize);
    window.addEventListener("focus", onWindowFocus);
  }

  await loadPersistedState();
  if (disposed) return { status: "disposed", dispose() {} };

  if (ctx?.rightPanel?.mount) {
    panelHandle = ctx.rightPanel.mount({
      title: "桌面宠物",
      render: renderRightPanel,
    });
    if (ctx?.plugin?.surface === "popout") {
      panelHandle.open?.();
    } else if (ctx?.entry?.add) {
      subscriptions.push(
        ctx.entry.add({
          id: "pet-panel",
          title: "桌面宠物",
          icon: SMILE_ICON_PATH,
          open: () => {
            panelHandle?.open?.();
            void refreshBlobList();
            if (state.settings.linkSessions) {
              void refreshSessionStatus();
            }
          },
        }),
      );
    }
  }

  if (ctx?.ui?.mount && ctx?.plugin?.surface !== "popout") {
    floatingHandle = ctx.ui.mount("floating", renderFloatingPet);
  }

  if (ctx?.commands?.register) {
    try {
      await ctx.commands.register(COMMAND_OPEN, {
        title: "打开桌面宠物图集与设置",
        run: () => {
          panelHandle?.open?.();
          void refreshBlobList();
          if (state.settings.linkSessions) {
            void refreshSessionStatus();
          }
          return { opened: Boolean(panelHandle) };
        },
      });
      registeredCommands.push(COMMAND_OPEN);
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(cause)}`);
    }

    try {
      await ctx.commands.register(COMMAND_TOGGLE, {
        title: "显示或隐藏桌面宠物",
        run: async () => {
          const nextVisible = !state.settings.visible;
          await updateSettings({ visible: nextVisible });
          return { visible: nextVisible };
        },
      });
      registeredCommands.push(COMMAND_TOGGLE);
    } catch (cause) {
      ctx.log?.("warn", `注册命令 ${COMMAND_TOGGLE} 失败：${errorText(cause)}`);
    }
  }

  function canLinkSessions() {
    return !disposed && Boolean(state.settings.linkSessions && state.settings.visible && floatingCanvas?.isConnected
      && floatingCanvas.ownerDocument.visibilityState !== "hidden");
  }

  function syncSessionSubscriptions() {
    const desired = new Set();
    if (canLinkSessions()) {
      const activeId = ctx.activeSessionId?.();
      if (activeId) desired.add(activeId);
      const sessions = latestSessions.map(normalizeSessionItem).filter(session => session && !session.archived);
      sessions.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      for (const session of sessions.slice(0, MAX_VIEW_CANDIDATES)) desired.add(session.id);
    }
    for (const [id, sub] of sessionSubscriptions) {
      if (desired.has(id)) continue;
      sub.dispose?.();
      sessionSubscriptions.delete(id);
      sessionSignatures.delete(id);
    }
    for (const id of desired) {
      if (!sessionSubscriptions.has(id)) {
        sessionSubscriptions.set(id, safeSubscribe(ctx, `session:${id}`, handleActivityEvent));
      }
    }
  }

  function scheduleSessionRefresh(forceViews = false) {
    if (!canLinkSessions()) return;
    prioritizeSessionViews ||= forceViews;
    if (activityDebounceTimer != null) return;
    activityDebounceTimer = scheduleTimeout(() => {
      activityDebounceTimer = null;
      const force = prioritizeSessionViews;
      prioritizeSessionViews = false;
      if (canLinkSessions()) void refreshSessionStatus({ forceViews: force });
    }, 300);
  }

  function syncSessionVisibility() {
    syncSessionSubscriptions();
    const visible = canLinkSessions();
    if (visible === linkingVisible) return;
    linkingVisible = visible;
    if (visible) {
      scheduleSessionRefresh(true);
    } else {
      clearTrackedTimeout(activityDebounceTimer);
      activityDebounceTimer = null;
      prioritizeSessionViews = false;
      refreshSeq++;
    }
  }

  const onVisibilityChange = () => {
    syncSessionVisibility();
    if (state.settings.visible && floatingCanvas?.isConnected) void ensureActiveSheetLoaded();
    startAnimationLoop();
  };
  const onActiveSession = () => {
    syncSessionSubscriptions();
    scheduleSessionRefresh(true);
  };
  globalThis.document?.addEventListener?.("visibilitychange", onVisibilityChange);
  globalThis.addEventListener?.("ekd:active-session", onActiveSession);
  onVisibilityChange();

  function dispose() {
    if (disposed) return;
    disposed = true;
    syncSessionVisibility();
    globalThis.document?.removeEventListener?.("visibilitychange", onVisibilityChange);
    globalThis.removeEventListener?.("ekd:active-session", onActiveSession);
    stopAnimationLoop();
    for (const id of activeTimeouts) clearTimeout(id);
    activeTimeouts.clear();

    for (const url of liveObjectUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    liveObjectUrls.clear();

    if (motionMediaQuery && onMotionChange) {
      try { motionMediaQuery.removeEventListener?.("change", onMotionChange); } catch {}
    }
    motionMediaQuery = null;
    onMotionChange = null;

    if (typeof window !== "undefined") {
      window.removeEventListener("resize", onWindowResize);
      window.removeEventListener("focus", onWindowFocus);
    }

    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }

    if (floatingHandle) {
      const h = floatingHandle;
      floatingHandle = null;
      try { h.dispose?.(); } catch {}
    }
    if (panelHandle) {
      const h = panelHandle;
      panelHandle = null;
      try { h.dispose?.(); } catch {}
    }

    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }

    floatingSyncFn = null;
    floatingCanvas = null;
    panelRenderers.clear();
    previewCanvases.clear();
    for (const entry of decodedSheetCache.values()) {
      releaseSheetCanvas(entry);
    }
    decodedSheetCache.clear();
    for (const blobId of Array.from(thumbnailCache.keys())) {
      releaseThumbnail(blobId);
    }
    thumbnailLoads.clear();
    thumbnailFailures.clear();
    thumbnailQueue.length = 0;
    thumbnailQueuedSet.clear();
    thumbnailEvictedIds.clear();
    loadingSheets.clear();
    viewCache.clear();
    activityById.clear();
  }

  ctx?.onDispose?.(dispose);

  return { status: "active", dispose };
}
