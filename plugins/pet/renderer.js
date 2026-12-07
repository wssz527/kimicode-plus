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
  { id: "classic", name: "小蓝", description: "系蓝围巾的小猫", palette: {} },
  { id: "gugugaga", name: "咕咕嘎嘎", description: "短发大眼，穿着企鹅连帽服" },
  { id: "doro", name: "Dora", description: "粉发紫眼的白色四足小团子" },
  { id: "doraemon", name: "哆啦 A 梦", description: "蓝色圆脑袋、红鼻子和口袋" },
  { id: "no-face", name: "无脸男", description: "戴白色面具，捧着一粒金子" },
  { id: "totoro", name: "龙猫", description: "头顶绿叶，肚子带着 V 形纹路" },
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

const ARTWORK_FRAME_SIZE = 168;
const ARTWORK_FRAME_COUNT = 4;
const ARTWORK_JUMP = [0, 0.06, 0.13, 0.16, 0.12, 0.05, 0, 0];

function drawIllustratedPet(ctx2d, width, height, artwork, variant, kind, frame, facing, reducedMotion, scheme) {
  const size = Math.min(width, height);
  const run = kind === "run";
  const sleep = kind === "sleep";
  const smiling = kind === "happy" || kind === "wave";
  const pose = sleep || smiling || (kind === "idle" && frame === 7) ? 1
    : run ? (frame % 4 < 2 ? 2 : 3) : 0;
  const lift = kind === "jump" || kind === "happy" ? ARTWORK_JUMP[frame]
    : run ? (frame % 2) * 0.04 : 0;
  const yScale = sleep ? 0.8 + (frame % 4 < 2 ? 0 : 0.025) : 1;
  const tilt = kind === "wave" || kind === "error" || kind === "drag"
    ? (frame % 4 < 2 ? -0.05 : 0.05) : 0;
  const naturalFacing = variant === "doro" || variant === "ember" ? -1 : 1;
  const mirror = (run || kind === "look") && facing !== naturalFacing;

  ctx2d.save();
  ctx2d.translate(width / 2, height / 2);
  if (kind !== "drag") {
    ctx2d.fillStyle = scheme === "dark" ? "rgba(0, 0, 0, 0.28)" : "rgba(36, 30, 53, 0.12)";
    ctx2d.beginPath();
    ctx2d.ellipse(0, size * 0.44, size * (0.26 - lift), size * 0.04, 0, 0, 2 * Math.PI);
    ctx2d.fill();
  }
  ctx2d.translate(0, size * ((1 - yScale) * 0.42 - lift));
  if (!reducedMotion && tilt) ctx2d.rotate(tilt);
  ctx2d.scale(mirror ? -1 : 1, yScale);
  ctx2d.imageSmoothingEnabled = true;
  ctx2d.imageSmoothingQuality = "high";
  ctx2d.drawImage(artwork, pose * ARTWORK_FRAME_SIZE, 0, ARTWORK_FRAME_SIZE, ARTWORK_FRAME_SIZE,
    -size / 2, -size / 2, size, size);
  ctx2d.restore();
}

export function drawBuiltinPet(ctx2d, width, height, {
  action = "idle",
  frame = 0,
  facing = 1,
  reducedMotion = false,
  scheme = "light",
  variant = "classic",
  artwork = null,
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
  const builtinId = normalizeBuiltinVariant(variant);
  if (artwork) {
    drawIllustratedPet(ctx2d, width, height, artwork, builtinId, kind, f, effectiveFacing, reducedMotion, scheme);
    ctx2d.save();
    ctx2d.translate(ox, oy);
    drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit);
    ctx2d.restore();
    return;
  }
  const eyeColor = ACTION_EYE_COLORS[String(action || "").toLowerCase()] || ACTION_EYE_COLORS[kind] || ACTION_EYE_COLORS.idle;
  const faceplate = scheme === "dark" ? "#0f172a" : "#1e293b";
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

  drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit);
  ctx2d.restore();
}

function drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit) {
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
  const builtinArtwork = new Map();

  function getBuiltinArtwork(variant) {
    if (typeof Image === "undefined") return null;
    const id = normalizeBuiltinVariant(variant);
    const cached = builtinArtwork.get(id);
    if (cached) return cached;
    const art = { image: null, ready: null };
    builtinArtwork.set(id, art);
    const image = new Image();
    image.src = `data:image/webp;base64,${BUILTIN_ARTWORK[id]}`;
    art.ready = image.decode().then(() => {
      if (disposed || image.naturalWidth !== ARTWORK_FRAME_SIZE * ARTWORK_FRAME_COUNT || image.naturalHeight !== ARTWORK_FRAME_SIZE) return;
      art.image = image;
      if (state.activeSource.type === "builtin" && normalizeBuiltinVariant(state.activeSource.variant) === id) {
        renderAllCanvases();
      }
    }, () => {});
    return art;
  }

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
      artwork: getBuiltinArtwork(state.activeSource.variant)?.image,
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
        const art = getBuiltinArtwork(variant);
        const paint = () => drawBuiltinPet(c2d, c.width, c.height, {
          action: "idle", reducedMotion: true, scheme: panelScheme, variant, artwork: art?.image,
        });
        paint();
        if (art && !art.image) {
          void art.ready.then(() => {
            if (c.isConnected && !disposed && art.image) paint();
          });
        }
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

// Lossless artwork atlases: idle, blink, step A, step B.
const BUILTIN_ARTWORK = Object.freeze({
  "classic": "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",
  "gugugaga": "UklGRlpAAABXRUJQVlA4TE5AAAAvn8IpEA3IEsC2bpsBhCV7oO9/X4v2asfVXj8R/YfktpEkSdl9rAbd68wX8J/qBPZaO9LEhBFWxAC2PSBNSxhhkyOIJKWXCPm6LRFhgRWhHxGSZiXsvlII6pMSRmxbxCVRatKMhBzAQNaMJnHllIQsT6QBuzyStCY5HyGPzKPWvLbmBdTKSQlpdu8G0Oil2ZyVcHM5p7emHhTyyS0vEfLsq9dxuylEFXpctz245S3CKB+gXqXacHeL2O0oEjy45QXCYEHuhedxSOrrwugdGKiwyzw9tIWfF0YFqgx2kVSivirM3E9bMvMkfGTLG4QwOzNzWWwQS+Ze35g3hFmEzgvhA1teIYRJ7qNmw/iZmTmI94V+UIgXCZkJtAZ4QJ4SjvPgllcIWT9APotPn7UJCUHKYZV3qWxjHcgZCRHBKM+kUrI2rNKMhBHhzY6CkCgmKWk6wjgXwyREI8guaTLCKNm+kJTWI81H2H8Zj9ogzkRIBgBeB7IRgshZCK9NyYsWslfclITmelU//wf1rYT9IWHvVO+9x7LkUZ+XUB0lIDOiR8xKCKkNIo4iEO8QBj63BbqxJa4M5ZfzHUJ8bsudeHWdi5BvEBr2U6vH/QJppk3cGBNwDQZeItTVjXl3i31OVhF+1yPcXK2jCPwhHyxgSZKkuqlwCNrM7Pufx5/+UqzYzOyNFnr3vScdAK5r26qVkZPnuDvsEqsp+XS+gMrdbp7g7pzcwJIkWbWSOHw9B/a/ssbd/XLOnP4LCAoOtAOWe2mBYi0WI6VM0aSpotHuPpLFCEUXE4x/5DGKKooRWYw09njPxfDL61buU9jDnpqWTkwxz9tZIOYZVTq4cC1EiNAeXJG6VhkMZxaKkYqVRnuCwc819P6uGB60y0r9tTwYaWubo/aEKMJ0hhG1gvRUa+ujGEbtUR1GSpUBBAI3iHMC8U8AXkaqGYY24pxAyGD+CyvAiEYGxsWPFUKU78ov29Ao7fC/HRoZ2CA+LIiF2XIaaUxCWB6zBoHE+KYxGAbjl+5udzlICLWKNAaxPAvLoT/uN8UUEDorjVmjBsPAfyzMx5V9i8V5TKpR418zDI1MMd+SxiSEzspjABMxnIYz4yhjSIgBABmMK1UM46hqMHiRvhPTGoYbvuET+JH/PAbc5hP4WhBGSmpjo8eGZwLAGYwIe12VLrUwTDByGIMG3FTkWYIEeRYwvBRIb+hLgpFmTZXJpkiQIAGE4RjYYION/jYfyiwYAwCNRosNNAQhwnAYfo3DagUAWB7MJ9yIybcQiZGYtn0H0h1VFMNc56PntjmMH5w0pDtpoGsO81zojErXMX8uZnvj86givtnqmIfG/P5hlsPsTM+LYK7f5s9tvZ8ebUdi2rr+mG7fnh671+mer66vUzBNMN7Z6v0cd8qF3Kbj5bj3s7lqbACg5bRl82oB6QtiLodPAQBaNsGqkxfpen+LUH6HcgMAgFNY4kEcjNy2DSP+/9nthmLN7hExAc3OTAyjo0ZQ3t2OVrNmn8aEWhzgmlQqvSVrLvHCm3q4dCPyclf3hEpoTG2KBtlu3OPQH3bxgUZ9aFz6rDPOJF/5W1tt0LatkhtJ30koVqnKJKoSWGCp3QK7JKvRzNCMZg9IHmZmZnCz3WS2F43hVpia7RZFi1oylFi2ZZSqSlJVVlbmiZZKcqpc5yjLS/c2/Rr2njg+C2dpeEq9o1Cf7RMT1RG1vFuxDeHsyGUartH0wln8WYNazYJy2TvM2eHeYUbnQi5T81BFLQwzNMS0QhGWbNtW9eZZ+9xH3ycy25IMQVNIDidtYLcg3IGUOSlyC9yEcJmTmiGc/MxoFljf+94925Otbcvj3LZ13ffzfgrJ9gDDYGbKjSIwl2CUgiE3csNFGSVgHikeuZ+ZyRweigjpe5/bQdtGguRHNn1ED2FmkO0usocESZKjZhYWDxPZHFZeP13z/yuTJDfPk8XV3dPdM8ti5gHhrS5lhltmeC1+Acx0S/d6BYtmEjPMTFNVdVHmEzGTWTWBEaqr75Y9JVwcnTg6N2dprlYZ4R5nnN3nIi96La6IEj12KVZMC+0ew/zM3MKM6ps5RkErrKXWMU2bGboEaaaWQZjGXjNbXN4IurW2LZKc53mrqntGzCyTWQpF7robg1yKgyEedBUDs7qrvpdiJEmKZMsz5+CzYKzWl+tp85n/o51Oh23bBhJ/sriTtZnsk8kOEhtJiqQqLVOdT7mMXwEfrvQcv8n/+k3+1693WC+PAFmkQOVYyMYg4KpbCUhN3OfleUoRl+PLjrKdsyXDuxUqkU6N3KfzRJCjusVmlwXsEpgGpo1Wo9ztrQqRSIIc7kX6ZBowV1A/n0wsHPS5qoV6yIjdRs15OS+5cR/x40bG5JKV8WA4SpiZpbJGIddAAVcnpown2FsRoq+Rw72QTyfKmvXAfB8JaGmCRqlEzXyykI/u5KLSPpra+FzVUi8hXvB+rTLyUmrEA8KYEYC5kHX8HAMU1hh0xohNCweFt2hME1NeFuFCHXLXp9QgxRB9Ug0V82krqLWPpjY+nWGK7V9WIsPSKtHOkmukZaTKmAcOE3OQOVSF4S2GEmMLoqDmiEXD7yKYZWaJdyJOH4IZ47QEq3ShJpf8q+zzFFX1KZaos0+tuvg8ScadAT4hBWmH5CX+hZCUO4rKMJhvEMgEwGI2IZYG+3mzxjP3Gpt7CctbEQeozywV5gmKFmpayCf+T4tKWXyfUsU8RfjnU6sePp2TyOHOgKSD/9cG62CRsFmy4jCfDKsipJAIm0CkvblpI9bTL2Az7mPMPolvDVPKEZ/++xUL9DUL+cySFIf4JFXhM6Wc47OfVlP0We2FeIUMTUHkKetyMFlbKURZFCzJkAifS0h4zptksESiKawS2Gj4pL0ZtQ+m4J2dD/6bqdgkCcr2mawTf6YsrIp80oRUbJIQ5vnUqoaPjAqv0Ul4izgaKHCnsK4xpUb7LbXE0Fhu0gwAsoHwpJOMxVaixUHImB1RHge5igPK6okc4OGALBkZGRb18RFuNVefl0fwIh5kHDi+HAG8joacsOkSJCA5JCwpAs2uaEQAQKbIDB+wEkkCxEE3EbIZsi0jnghAL/ASrhJJFPfK4OL5fO1/F46aq8/xl9DW9osAMgDmlYkoyyFCJG7qRQv7+dnjguxOsvvyASBbYrHYSs0Ef1kBAOxeiycXUK8ePkWL6QNmjyC7G7L7jdoaqs89kGbZZNp6ZN0AeJssXerOfnnFmYA57UExKyLxiClJrGSRMFWYfQgAQHz3Jul7W6k/LJIQizhYnB/TViGcSdm3lt1y48bCm2sFQy0XeMjNIdXikbBaJXxmHx7VbH34V6NGr7rxf2YwPfOJnGpLV4k82LF73TkXvGkMs5pmYusaRSH/ezagzzXrs4M+1wR9zB0bc1s4/MaK/LXPWB40tCBYCXlqO2tViK3tHnZIrA5OG2ID3ESOh9654xeKCRQ1ft8nL4ZPnx1pxhpzB2NuQ2V8WByf8CrHbAwsQJ5wOc6LaY4MCKgMYOqDwJE5DdSQTUQkQDI5X2f3T/zcDc/9We+dMPXK81E3cOSNIEYMoWINFQYKvyaFo9LeKocvmIEBJSrTY+UxXIhXMr9xJfnkRug+vXegUj51gzSF4KPyOR6RpkifDAOFlXWmZIaOIl8AeN1eORejATzEjQxJkZrpPPWp3PFTP3OHT/0cKbmTCl7ixVygAvNjc8FzgV95ozBj70kz9p7iUKzYX42TbfyZk2x0ocEjKJnIpWrjyqoE6GUAEgrymQqh+6RSPBQvw6oK4gvmclDBpDY+HlBQF6H7qHWOpUChPteWGTDm4z8+q+LdcoCtFfvmAlgf4aYq1scXKbjB+T/peeH3ep37i6zl22WPV7m9AIAirISIQWSja0cAPIVuAtBb2EYBs41SmykR+lP/zFxCOXWtPG0Zn25IKD5FHJVwQXV8tlCE7hNG5Zi75fTV1iSMS8OwZCFN5VLsTeIAplrewXGaIwUcGHtosbGbF4oWb7n1l8v/t3L4lBw+CQCYzRNm8ShLEMTP+Pxrn1c8TH97+37vddrVaVl6eKtzbr1ybEzB4G1i5dURmA3q/Sbl2DHuvgX6vIMXp9lSiANjojY2dhM1YB943LlJImaNpGRYIk/kEAPVgOnGerJ0hFnItNMHRUO75Zdxyy+LE1mXz8rl03RTl5nm8oYybpnDSyrYk4lIy/LP/vwHFKt524PX6SZn9aQUB8gRijVFJOAibCYwlYBbpM96knTALGza6SgaosbrsxSwMTYM6YaVYfNqdeOYAIAjtlvJELuefNquX14BuBi8XBEJcODnIS5nBIogDXiztSPHcRy4CVO2QBKzYcWi/Ot4DJYq0+eI7a2SAbuefEpN10fAhXsgxnjOlBwW1opHpAEMddzy2BW89rv/bYet5wmHqScX7C8MU48ven9/YxseuYNekyyooZYzKSusj49YLjcLaVK4VhBwEwr0eeYtj11WA/aRYHl749z7xdzJxVdJGcSMhjWlTMG40BrcRDYUjF0Lad2233zB9meeh24CENIFnPzaZ5z86meMT7k1G7dnYzdtFRmBHFIxRyacx6yKRNsz03ItIYBkVmk+rYmbKIZSxq4Vab18/vZnnlPT9REw8GYwkbqv4Hd8Hj4+CQ1rGkq1ujCmeUyu9eJat222Xrbt5guiDTGr8uxc7hyViOjpL3+CAPIiRlkm5Yadm2UVoNMn+XN37YI3M0gkFOZzYcSnudaHX3y0j6wiudVwfSRYzi2vMPF3xMQAQwZGbbKM6eI4mquGCPEcQ5eT/7fv5Ufg00LIUluBZC0kNYgven8fhVRWP1y49y7yAoFds6F9Lc8LAieIOECp8r6hvFR3IImnNB8R5jlWupzc2/fyo/BpQ6jUbH2aoLC84rOxYTDwA4BLyuoSHSEi5GaQw7wbzdXEzc+9YfPtVxSXy5K+MUhtjZTO0lqJNcuWysvtS84GzV9LR/5+BmTnXgrTw176sLf965ec9+a7lO9trVp3icu0ItdFF0DXgYHhw3cR03lZOQc0KctHbhZyFO9G/O6bn3vT5tuvKi5X/HDN1id3zS+zrC2lGKUG052Cmd6gyOUltA9JBxev3eZrDm5y/l+4ybl/gvIq5RX8CVIaAQAonwBkzQZSWoPpjz7hjJe+5otS6lbu3vsVWYqMYr1cswJHORpWwTyxYaghktVL8wnzZoE7V5x8TsGbyaOnueUGAGzNMF/CpPX/mQjtJcgCJcOp4tlDMPAzyLuIDhcB4J8CAABvawDnPYWhvwEzHn0CWYdXZR5eg8FeYdwa98Ksc4iPaFuLs4XBLupaYx44tdLkcyfvbMVHS2W0sk7w4ssoNlc1IWgYzJk99PRy9qD9RfyZ9hel/cUw9UXM5z8Nc8TvcP7TAt668zhP3WI50J0F9h+MFyi7KopU4u4byjcHtleYfE5xWN7MuK+TEoPMoO9neYDx1ATB7Iww0MAN3BIfoc3RHdocbgPavRdtj70G2h15DVzw8H1m3n8fLnhawKsryORd8NatNEm5EDQcQFk5NjGMNwBwVkDn/sSBcq1BhrPS5POES4FonehtRSg6dbhs4OjQ7RloQtAEwsc7QqLhZ69cF3Q/Z8rbAwDAq8sEyOBd8HCJhDjU1Wl1Tnw50rGjsPnEMQp0sVfKKfLIq4W8srLkA3XjrmlouuUoC5uUzJZSxmgw4KmabaMlNcCJ+5uDYHOQMm1UAO9yAwcAO+I4jgMOwFcwcRxZpwQgkdI37CaOWhTpXVnyKehlgfjGczFGSfDF3f0D7a66EgYgB8xaABwAjH/ofNKiunCcIFIHIKT5DpfsIcEol3Y0inPWiDHskCErSj6nGIN98Iy+T6RxnoBFI+XQYIRwgAaMuAbYEQfgD8TKCRbl5bwEx7IBWOg8a7iB5jyAQAic2Ut8JdkkK0k+8DIt3ilExWJRiAURZ7TPOARdKJxmEXW7HeDOvNFUHysJADBJdWnOr8GF7lMYbv1Zx0eDWCwGPt0fbq4XMPkWZoaopE++g5lRwkqfu9nNZVqAJN/sE/6gHq0gOFJ+uQCUOXta7JaanKgz79AB2E+w39gnnFvjeQeYA8VmxIHOBzpgD7EvkQ11Mbcdhrw4QAvlDEGJbvuEciEeh40jqfUHCBmSjSzRfb78d4aVPqf4ovsRR4LrlLIsCrMDXyXJ4AhIAvYQu40HGtjOeW57x+E2TNpnXAodALKJ/cS1zAd+K7BHXs0CgCPl7TmODMnQ0wxAJCgr0cR/dyFRrHknYr8zQkD19CkJUUmfFGQDUBJDVDj+VvjoU9DiWbwLAXz8+/uEF0ezR5AuMFUEmCTYQ3zK1jTzgYamW5KYZEbFLQwtEwDlZcQu41d2jnQACglyZ85Aai26kDzBjQHA/QLb1dHnj6mmT76Di0BY6ZMh7O5liooxykvxCeBc0oNcgRHp9hwAJr1d57fHnnMOAY6LF7UI6oHDOTnzV9fnmFmhRIB6Ij9AQ9YkLuwJQWJVjPEIccT6Mxyvjj5ZNtX0yXKbg4SVPi+PwP3hkQAWz0mlXNgjGGUdhYbDNeV33a07jwNwwSWTjKFeHC6RAEqbAAAQZ8gX5lm41o3U/ffrAfiLI8DXVLf6GlX1+Z1hpU8WYZSiE69bfo5P8jLvd76tvEg6kSNozENPBnCAUa/ncCgJenTiBTkB4Oh1a40ugHJRUBe6R6QJ84Dm+ZZcHxD+ezua+I6N3Qyw5Pb5A9TG5s9how/sp5gSgHLJ+2ckfN//HV6hRfmzzjjAAKwXDkoA4Nbl+M8ALgigkzB9rTsADB/JPKTUUv6D8GJlijpIG4mnI4d6ye2TizBHElb6FLTYDZtHrPhEHUmwu0/mvS3m2G+sXmQc6HWBr/AL2YYTd676KgfZ4Zd5HQ4A1AwVjkIhElqAnlSd7Tq5WTj2Ps44PuC0NF4mYHGZmfX2oTxKBfPEI9wKa8i6Gb4r5hXuMyuq6fOKsMPnOB8KAHDgfGPVYFoS+j9x0Pik+IucV7zis1600P2IAxImfdszF0U8Cwx5OMakJEwCg3s6R5eHXVPMeMAGU9weyDPqVcZn8FVq6fM5PhB2+MB+mGIKojBM+Q/Z1cvCcjxd6sGZriS+jS94EY7mOMBzUx1CVosDwCQZB1yQARxpjQ830FubYBqCxohfs5ApsW2VssMUiCRXDvm8PB5P3U38F+AMo42Dpw8wBtyYA4LrSnMgDrXw3AywkI3BBUfiAheMCw4+R2J3aZoADOwj0vxyPPUDFgJwJLOHGjaq3avYV6TPuoPBraKPZcDnhB8+8EVlVHziPMHcx0f3236znMwowZl/JdagTLgaDaNBln0Bz23lWLD8hqXuG/6HPG8cDEBPcG+314PYc8aNyr3TpwfHAiPp75s9LUQQ1fGpEFbWqaTP19StDC989gC/Cyw4108yAAgMaM9t+HvwXJ7Qt8HoCV8KTwAAoHmI5z0PF2rCR8GX1QoSEwWcYcxgfjsAgGFBRqU8n76NhOgzVHDrNeCjQCNkHxXKUa19KmjV06egxZDVOUKU0cwn8N82Jsaph5Dqha9ir9ldhz25ah4A6Nucw9ynm0ZXGT0JcMU7HwQAKJyfs78C931Of/tJl6/wc/5+BQCX3/8WT1pbO7lGI9MQpN5vJ/ABkg57lENUtXuaWyU++3QtRJ/zAHD59hZP+AJl+FSPHNXaJ1o9fY7z17DYzflAWk/BgIMmlze+73fbrNw1PE90Gcvs0jp153hKI13Gg5w6/W9MTIIHLHdisbzF+QF30Ns+ikN/f+agx4decv9/9t+8xQd8AADGwH/57V8KgAXqFeLzyv09ew33jagnoG9zocFsBPbpIhQfx51Yd57Rcvn63rP/0B96cag+apRjOOEDRGOyJTa3gZSAwuhdNHLG56B/if4FnXusN6FLJ0/HtMxymYSUq0Qwrfcngsn8Dh5G10EH3cAr0W1S3PhobOSQS9syQjG5tv2Rn2S2Jzm5i72/BhXEvBaOE8SEIwuB6u/Tv43+LQo6sWoj+ODnOarfW+HD/JXlfSIjW1nHx/BUHAYjJvvtcK8nw+yMG+KjVjmGDz4eC8gq2txWgEsE44yhBAzu2/5da8QcKdyrNcwRewYMWG0DVoNXB5V0IoC33rIMWMZwwD20YDgDQP+I/kv0H1vBJPpglcGyAlmZEEjrBhABShvIGOC2KMBn8Erbf94qHUZFywks5yNAWBwOZ7F2pbmgw8ilLe+jXjmGDz5fS0yf28lX8HR0UT001UE3jJGSAxsbEbLIzgZIBghPjmACQUHNOvcQ/uGiW9//YNJbBsl4AUL6yv8CX1HaIhb7W1+rDB/Tsi3fvAgeH1jGR1iEa90JHd0YtNIGL95leR/1yjF88NE1yovNawBylEsMYwBKBg1Nsg1qr1u0DsD9H96zGcAkZ2IAAP7hfkdxuX0duDJQEMaBTiAgDFDWwF8MTVeAz6DVJmERTEwe+vPlIb/g3+CR8a//2FRU4MMyPgBYHkxQPoR4fXm95aZjAAV9hOCjWjmGET6x4pAgUloCjwza0kUjfeS9xhIIGIBrHDKq3H7YK08Z9vLR11M2nKBsdkKbffwc9A8xMBPRxq0IOoBruZOTNqBGzmF78KGkPWlQNh/KVgYXctlJEwBGdBYoMvj+2x0AJwk9S26MdAm+Ek6xTAE+r7o2BSUui4GEHCgbIXnIzwUAP+zFQ6ipl/YRij+Cy4/opWXw/cEgiY7jFHQxBxfVgCV9VC7HMMDn5XcB+Nf+Is9uFZE6hNzIHsNhxLM4aGGbGtDxsNz08caxk7z94tQd3jHwGhfL3Z5qssyKWvacbtW1jz1OnQMgl/4AyJllMEAx9N7GHfQupXvXHK9b2jXCnQMn7MeCvuSwOavovloedrwIgD6SdqTMd1IQYm1qh7TAsyuK+FrRW9mq2RtsXxOKDwgFI5GXrgQA4Ed8Ej/y0yAnlvYRQPXVOwCta/S4/qqrE/MzjpuzT3XLMQzwAbKQWSGlLUgjZMSPpBIqykVdX1IA2gfe+K0T7y0pHIdXN+DCUS4S/JLWstYIULR+cEL/Ot0gEiFZWRnouNTKFzu542WFyxPwZ84bwmtZty5SLCAX7NhiI+P17jYoSJmBg4QQwivzh8T+w3f6GvxoFKjmPv1X2zLnQMmBFOgPfsiLtzd49PD4h/5cD/klfsRPBcJKttUnYrEWeP3MD/P2+jkc9sFcvuReMriXikwY0gwcNoqiZX1ULMewwGeI+NmLOtBeSAeAMMB0Z+S+YxANCgL6m/iGyQ93chaLe/3zqMx2+N1WJoGesnWQVIv5qJMPHNK/DiAXAABrGVmKdnWr8+LtDnvj0+75NqaH/KqYYJ1Jeh5uPEefPaDsZBwf9+xqnLkysJmRbcdRIAgBpIP2CiZ38bMuUN3KDZb3iXMQ5d42+oPBRH8E33ycP+wuUC3nIx78bUDvs1uOwRghOSPs/shB2L0xRiFD2wHcvH2qV45hgY+ZKdhxmeloEUZBTQ0uxSPyLYfunlpmjCvRYSyZirP34ZMUNQJ4QzpgurnOyon1N1cOOKoAwAbOwyqMzBLmOfsxoTfgslYyo6VS9A7LIWAxeN0n5dJjB2OFkfuO+XKs6S3URmARel+yz5hvMD1Q7X3u32AZdDUOW97VHkToJ8Bv8CM/rR0e/C3SEj5b8JBvA5AQNlpsndt3V02UcHffNTYiBB/1ybHDOHycYb/urt3dd2zqFjb4LK5wCPZTCQBhmC6M3HuzbcAFstWyNVEhAKyP5ATgtb/5AADBt5QVZYMONx1a6UOD9wfILfBg4BKgdz8Vr60OwVq934dFB5NuIxCo9j7uggGA9ztqusOMRPAM2PBQ/YhPi9d/NwDrW6oSP+wub/AOeABCQVhbN5bt2VxzlmwjsJWmEHxUKMcV0LudNiUIF3yKRGON6Y7GCaf/zHCmOb7DkF8uo5FR4LiNlbHsJ0qGo1ZqdqSPMSYMNhUqwpzIrMMDBwsnY1pKR5ZZ9u1P4ZhnYNo9ANAnJTfCtC/o4nG2fnIjacPKrp3mX/0GI0kCFWXc+I+fG2zRUt193NHeyFNfIRAwI5DJgD6h+SRk7ZI+ql7v3bEWgS0ILIYeFIxg4H3CaF2mUHzUJ8f+KbZxcifX2gr0eSSiSj4Z5rN4px4TYhKLBKMNAzANQ7DhCmvbWn6/8vUTbwBmDVOX+d4lB0WA7QPjgJBtinQ+utjsxHDoz9+F7b9wHwDQWsC6c7RqYEU7B+6YMTlKNihA9tjcGPF4Nf5w+NicNvTi9SlvdeUNG6shvxbzgAEga2DSBHGWzxJwq7nPw1t79bb5epQNCBQEGgkWBEMa1EYIeALgAZYqAHIKALrdtdcFI4xVugzejOtC8lGZHMcvho/NaUIvXm95K1O71sbGoECfdq2okw+MNa7pSLKoYago+t3UwsSJwl4y+8idya/cPLi0wHgfoUe2LY+vcmZR9ESg9RytvPBQOr7/LZe9cWKVHnMAb731FgBZwqxDDHtl6nQcC/pqPZf16saFy9i+xqwKO7g/HHMkbtzBKuxskphcYM6QehouLIKka3osMnMtVHefsZJ8x3WSYTfYVpb4kx/x14eknyyeanmfggEA1Zm1iKYLhFVIlsI+QvFRmxy3H6PZDu6XY47hxg0aCntTuk92FrcGdfDJtJj+NRwAi8QzAFgA9t8web2kdzK+M99g+QNuhnlWMUxSTrzacC6Z1SOrD23OsjB3AXe3wrF0AAtYALChZIzxD85lDfJb0V4yZxSrLDAM886whSRvxcp7K0zJ6GzixOgGAPA+iw7AWU0IfGj19pFX2kikawi6jNDg+lmgME6GXACW9wEIrK1ho+QQKSGQxmBIY6Eto0VoPiqT4zCZd8AWlrx5Ke+t0JLRmiJ98maiOj5ZFRNBSDKyTkYSjJ5mLJHWysRefJ1krUjmiozfkJEV7zGPsbur26wd3XpthZbWbczIsl534uhfDtNelSAQAAeASt4CoDNNwxks1qsHfTm4bLyAlpwwLU5abp07xP3WZdyRIXtFsucoG2xiZ2m9je2X3beMhRe13AY1MjKyJRpEqN4+UsGjQvIMOeDEWZ6SLwwYyuQGoBviI+jWwWccvugUhGQEizlxLTKxj7QuQvNRlxzPneF+R23c0UX23LJn8rcm9pbWmSJ9Ws2RNYe6+CzeNMB6DKyzRM/A/vOMroxtpGHTu+IbpHRm8+ZWOi85K5hxNtzZpu4e3FAry3LF4oJl3JwL+dth6egmEKJlI4YooBPlDDYCpVQ0G8EQOVv0nBxcqzudTkfuipTOyr/BnZjRljTZ3x5bJg8s3TFLbwUQVlUMpBr7SEs7t5MNYvWYuONKkGrGIAyq8KEE/NI+AgCoQ7AF1WA2txwjvhx3tRmt/ETIPiqSY6dTyJ1b6WwonQ+4Kz4tHPDJkPf9a+8wzBBAl64wKqEkSwwtU9twTTKtLblhsiIYZpn9WnFbul9t5/z/ghfpfkX6fij67kSrdWSSUsIDwSL8WzkEkLZkibzGK/NqL8ervTKv9Eq9Z515uRceZv+sRy4vzEy5TiDCEZ3A32UvZWid2joTGwugVUnQ1XXLwGXGfnnHxjs3MnWGd3P3caXUGuREqAYiVB+x5jcaVNGptuJ/bllsH9XI8ZHThUo5TtDfZY+yxPfJ65j3vT/cey/A2tozAAAWgcltaqEmIkUqGIncoC1rY54JLiPSYDb/WSMuyQYDAECytNDS2NIIWIhhJ62mc9jYEhQCRcw146q19l/JT+yv14zfxgUAANbm4RkAT58npqhp9E0N1FQlPrlTtGxVhepDiLZO1Zhbhk/1yjEyLq11/tUS3yevIUKcaXj71md/NnWCO0Dr6iDBHKCPlbwUY3Qp+RltUp4aKBaUyYIpHLE/q9clO835fdiPce+zAiM3hILHQsFj/OhvyipakD5WGtAZmBL2yfHlD89h/cMNGXxsTzRfieoYmaPwLIbgeXDHfSW+Z1Zn+6Y9k6kSHxMzZz2mUH1s18STtwyf6pSjZHNPiC9/uIf1n2ws8X34k9M1n31dASwRXy4w5tQPGtdDYPICopMJKQMcki0Ycp0TBIa2Zk2zKyRzUn9AiD/0fVqdR+o6SNkQyh8D3679mG8KLJI9mSeqKpy7fd1lcRnuFGdMFi9/JfbFaOzUjxgNS+b3eQAA2zf5Z/EIMVXi06FBBEL3qRHJ+FuGT/XJ8eWuhLuKM8bF678KA3wAXnp9Dmxn+nNSkqMoKjoqu7UFjC5GkSZc0FkWaC/RZUldzAkiloQAEEP/BK3OAQCg20NWSIJQ5VaDyyKHXZAoTNtk2pIHeVYhg43RBXUlmcKRGjICbGf4Pf7xN5u74OqXrD5S4uVrX1xo22TcChN8gJc+Pb/j73MSAIDFzmvJ2xzAV+mf4xpwTNpWER1lduyXY/oKd2CNwSDRzZ2G87pv8rIntVH5LIqRi8HL/lg366SeUBqSqmZUhCpiTrOcPpWdY+enxRycTP0rT3MBsgIAJ5+XIVnl5vVB5CKYxfYZ3Hr4VIMcG81/cnqWnb0TRvhkVQyDkTRUFkCS2FUOHyjWShX/WX4AsS6Hl2GnaF1DNIdkY8SJWWKiQmUv2y0+WFIRwCc57eW46s1pdEQv9Ww35saOCR7JmIgNWZStYkfeF2kDERGWaiVNrGAkLcpJyWikkOnCLcOnc7PwUZccv2KibMiybOWdq6V1SJawwef4UAeAWoMLbWAXTA0LR2RDzNFq5V2R5nKPZugVuNX1ydSdpBGPp0QWcvB8/zvHax1c9y8AuP/f2ve7cyuYaEUvpY9It9eo4M2xHiaMtpm2xC6kIyJkNGfCyMrwAkv1yZPHbyk+3/W9d24GPmqT47EaJixtM2/Z0ob8MFaY4JPXbMMKSZJDUg8rzR+X+hH1CbPZKX67vOfPJoLG7hG7KyKNjWajHo/FDQxZcrDb/Zk2ufqCflefw8y77/SAP33RfhrqgdLihKEbhmOMwY7K8gt48p8bv77IS3rhR/zv4eUY3h74BtOQno4RJElQrYDqq9LnYJf7Uza5WvpdNWbexQP+hP0Ul+PjjKuiGJ9qkGOY4bOIryF1ktkC8IsAgEarGETxy7PaLdKqwB/aQ21+JZMk9aQBBztG0UYZ9BP2lfVDCqcEZ+N5xzAYgxyZw1ibWEjj7ycfVK6HPNRkqbE5BcCLQKk+B3sYhYyy0U+xr1o/okp9FJ5jmOMjklt5YavDHMEFSepIAgCKPy9B7BnuI4D5y7CBgY2BESGuxbXrIxaHs84YFec/f15wYcE9k0Yp15eYtXKSnmUurElSHasV6mNHSGpJLV6lPgrPMczxgccAi8aZrlgDIAAAVRmYrAU8G+C3I/QL4yzJNkQyztOXx7U1zvwyONxp99Pnwud9SeChETw0pJDaNgCslwDAvMCFeWONvAMsVapPUlvjzK8q9VF4jmGOT4I6qXuB7ZPMgsSduqjmLquWDA9mZK4muA73kQa9FSwFCetdWlyLa2PTSk5zmi/ms18OXkp6DvNiqs1PNM25KkkWaY0AhFXVkVCuz/xJJX3iWjzs8SFRJ86QqemOdNae5ZadKdPDF0fmRmssjglwDeHqAUjzM7iGc0BwsQPFv0Hj/4BvJtWFTC+8trqg8Be+imX6zNpQ6WaYrA4E1SVQqI80DxJAcFGq1kfZOYY9PsIs9c7ncf1zXDSYg3pBMkss4ydqb6ehMXIWmIBESnSU9DGVqnE5Y6KXaPfOM31yT8S5HTZO+BU0MFpiuSHP06OeV+vA9j087yUI8a4c8kkIsatrZHjXMa0NNXgUAAAXVkEOSckiZOONjZHbY3AMaDwWuJDIKgkrY5Jk8+JIWJ77jXUpKqmyUeLvN5zVoserWgV8N+iFEBtPjHdQqinY4P2XfLC3LsfYqhvcAVkVdXg0umJ9vmO5X6gwqthH0TmGQT6Q4IchkfiztURhUCdY9RurcbWMu6RD1gQpkWFYEZexMff9TfM2GJxtnC1plCQ7GAVGgdsXrEN78mzsUkue4/YMbxD2RojdE2EC8Q5AJsbJZLff5aeRXtFYhvJf/iOtqrA2NrmD2wtiATfX8MNNKNenf7YvuD5XEarPh6qMz/eGST4Cvh/SBFwDbT+IQBngfsT9wNB5gbIqH52WsFZIyAoJ++Jv7SVr2EjWUC50IPIBWchM5PqZ2DaaWNOK0M5CPvAXZBAknAYJaShV0GZaQCEH+QgyYwAlg88sqAUv/PAC9A9pQuk+22gVks9sH4VxPusQ36tgHxIAiR+GJ7ZL044fG5mG+xUTic1D+Phcm8tY0zT/vmWV88WRLrTbOFakgK5ud6FlgqOxu6hsofJZjyIOckulyAS1yCD6MT7hD22QJ6IGRyr/0epnxk8tze/42JbgJlC8z11kofp8aJjmcxemTORo2V0wBfsAQBPwsdwegW+kxGDbXcttQHbCSnNJ9yBhLiSy6gtey7K9UYhcpHIsw861/dm6vRq7e+ztIBmoUteKkslg+kLqSjTJoFxgc4bJdRCyNiW7P7zs5glatG6PRGgNrqJ9LpIdy7BzxZ+t26uJ0HyyvleyNIRpPsd6sXNCFXyG/9sZumRqB/sP+Ni4v3HXJEQjIrE9yhN2L08Yxg1D/S4ffxd/DpDjjcZ0L1Y895DcO0jDEEkPY0BFlo3LiPyCT/+GTEkBwhy1qXFmWjnHKl4rhsPj/84pZ1p5cFbLoghmveVLEGPcS9T2GNrNr0so3ucglSHC+w2oNt8nv0zq53NQFFX1yUpTAx8R5Hg+8YoTb3LhZS6R7r/HG+3xII7MyaACLCQHcgtJPv4uBnfJAP7LCXU1WDZV0cNyjmSGbJ1s5zX22nU6opxqaym0xTZCSDPeKhY9YhiI6GymYbNYjLaNTpAJlNiJ1OsQk5eo7XHfPd6k3GfISzbJasX7DJZMVfvoc4QZknUyzmvitWuE7JNeTEV8ptLCKx8ZFS8rlzEHqJHGO8D6Sw82FhKzRkT8td2bJwACQQhaBIYaDb/ass3ysoNlG5fmXH16wQxJ5xq3jTigOdVF1kkyBZQm8mSdkVJsUm2CkFVwiB08hUqXIpZLw2r9Q2Y/YA9xoPWKmZddQPE+B0s2LkfO1aeXaYbQucptYzqgeahG6eNZEAFhnWExR80Yaa8FY8YhgsyxOQAkG0gKQyIwwbSAt1q823pEesSGEgoSr10l1bE/G5MttJZ0DZngdpFtHdlA7J1r/MrEHaLoCBVGW8DkImBSJmQWuL+RZuAukFF7RkbhPukxbShQkPLatdQwfbIIH7AX5uRtjfixHb7qEolFw5aY1DBQKUtGEJQTeNZ503lj/HJnM+EUYaraGS7ZyF7L4QYVuUZhyoUWughTsFmJyBbgHRY7l8psR3dk5IogFSUTsg5XO4KDTgOm4O36MGu8CvEevBvRJzfwBN50f0MNfApa3DEMbHRc55Dza9ltfJ4B6PA9l2CdvsnBQ94g4Vk/OTceMm1t49gInA0OkP3p3aahAklLmWL5eZ5509q807CrjIdPg0WSl2QE1npgRuz9CL6KrFNYBP7ruxF9qiafoHyflx8B5oxpa3NT8VfzLkT3fGEI4dDrBJWCZCrwwfRZtysyHuJFoQc6aTWc4ai68TfmIK2NgGOEy+7j1sVPsG2VdWxcZgjCoFb7vilJQCqYpz0gL0YJjsoTu7GwpqkZ4zrz4f+l+pVnkVSdTyDjwV4o3WdJkuPA9AnK9zn+AZcSQ8ZR2NgYZA0H2/tkO4Glk+zlKdZJnAAqfFOW40gOG+3APMHMsKkh2cYm1YKHttciuqeMM7hh05I8leRVFmDxhqdNEnCEW9aDUIWvqMOlFMdrgD5NG275PvfAZTBDbMYybjYkHna4VsZETgj1vsdWVk5GEiBMn3VMAJ1uQmviYskMSe8aHuRFXqIL9tq+pMLAToL7Kw1j1RLRNDzzPj5j84kNSP2U4uZlxHsggtQQfYLSfYDEAAgxwulh4XwhgOOEZ52UKqCqKtZ9ogF0YnF6sOqvVgG6V3TIKJecU6wEOWVamM00J+Mnvt/6DAsC2Ecwz6FH96HyfYAan09u7OwQbvk+e4GZ0o4YSuJXQUGNGREBhu+5lHWubWSBEwZO4HmqiRPXdOdv5Qk3DNy3LuYACtRyFGjYSeKFXGkUjECVdDW3CS8jFl/1RKAfrYEPrfH5VAaqW74P/X6fhIc4L1xq7PM4zwCg/F5rpLyFJwCVr1KFJ2ACGCC5IVT0i410IlPW3JxspjmZrKqrcmGpfhR4D4n+11Dj88mNtINnoHCfZ6sto7YQamPMUQ5LxBIVnelTAU02LTMkgyXSRoCwlH2QrnIE1kvTzmQZIfik7hayasvE9rNXgnwCuUNIGwQ27LzDODHrAAD2ihA8gaWEAn0zUBCGlsNhiYmQ0okTvwKwHphx9vIEa/seCP3AN7AC5OOIyERERI/igby4S2ILUIyhKbOJJe5/w4Nt1lkmv85hI2CtCsvwKEUsMmpHzsHzV3R8DnHjV/ENDGhKL9wBWAsA/JUbkt923yST2kTskvntpxPVVcELAK7m4YG+ggUONvqekAIDvgFWcnwO8VBnXCmnUpJVdIhxLmPUAQ9t0sZhRJvmzO4AlQamDwRhfbNQUZLB0U7gtESX7afSME4iEnhtxjJOJA7BZ5KNWZHxWTq/mnM7IPh+abEA0Aag5ZKlbwZ48APwQQEUhMWkHuAwtt8nebgqQwBa4lqzPMGHEGhergOsxPgIuFAUU7SOEiHbNluofBR23JBKDOLyhDjRkt+BqmYvk/DtZFLRwAK9ZGxJwmBx0Uo2RrUFM95qDSyEPtGWlJST8Jlsb6+8+EiwXKIjywc2CAzwKWAXnCk/WhDGKQAs8Fda85uogB2TaP11IsDZQQ9sSZu+JwEWAgC7KPiABnM0D/1+CD58w6D5L7sa3s6BlRefgl72Eu/SKsDI9pxcNNHOEzOwIEAZpzkwrNJmVXhCS4KT2QG89awXjrcA9AABBoF6VzqSFLG4YQpgckgxRutDCNFGplt7CY7fdCWjprWHi1jVyH1eHmGfUZapT5JrRzEPz1wAtvPqXA2ABQAIJvkmHXICgB0FkxS0LsASMUQsWSMBAEQsQM6au8F/Rep/avCBvu+XTxiHmw7I84SQw8IwauQ+MNs5e1ZEJLfQ27Pe/3qdbaBtRdNykipRteQXBqqWHrooyWCJWM5i0daWi1ECeSMKUi8hZ+9uZmQ+dc9oGQUfLG3bIIoWN2WXMa1cWSP32WYWDjklAwZ/bboP9g5adG4HACwYC5VJVAqttyGXLuuFSaZFiLIEAGIAcrangNNwBnbP9PGkrzpkzBJs33Q+ZWpFcWRgYZVFzGVVw/bh5ePdDaNe+KRmqyYdyLU4bW1JAA/vNEQCH+gT1JrhoGorKBnAEjGpg4CLRdGWJEHEAQCQjWSRuwH4mP6zIK/DTdaeBSOjhhRKjdyHb7h+/OuTu3S05nrw4iUS7FpuNbZcQx+osr55WZjUBiIWX6WBcfbhUwSAsPxbDnB3yz/gJvT5mdXzk4SElGyN2wd4eT7LDZn6bztpywO6LpQ7Sz5ugQcgGcB6S8R6QyQldFENQlYRwa7WtMciB8v3vTcxDuA5UGqSPjf9QxoWLAAWp53cYgDN14HafTCJlt+B0W4WAhgwwFkgAOzvZYZbBjeoV4x8oJy2JoizDeuJllUeMXR7Fx0WPOsk0weCWpabswsOkJy7bsSHzwAAmbUJ2Wxqij4mauTzrKNlkgIAi3VmPSUInYQnKLBExxCxQAwOl4QrIy21q8HnQU3Rp1GFfLZhDsoyRrGFuqurJR0CeNvy2K9tWTapk84GAZItsb3eFgI2OMcUwHZN0SeuQj5s87TfgLUA/JyGEX2fTgSCSYAHIAiw3gKdJLoiRUr3E3cAAHaXA4HT1Ax9UCefvJqpToOat0AI/aSdbkNk5dKGJ4HHExREUUyvIw+khDMep7LsdrckAM5NG58HK1k+8KhRA6gAcCJ4CP0A7PhBlarzg/PkDgM/8AMQAFBiy6+H4MFvLBh1hlMrWT7b2/DuEbAZoZ8z3LZlkI2UtscOkDgPvrfVswA9qUfqpOg6qfsTryNZYjgHj2KblSwf8moWZJSqGQAefsqO6JMY+D5spR3YYdCyTFEgyXrSepkS7ifvA1Dh4WggZ7uy5ZNI4GVwUxyACD/89Ja0JUqwRCN60KMHVh17doucooATReLEv3HOdb7XGlYRwIm9AFCMj5dwg5hK+ni94WZhLOTzHt2fVb1P7GvdhsrluFfzBYvI0e0Fihlr6/F6sDx45Uzk8gT489760mP71msL6y2ihxGWRAeA78OFgAfAjSGjVpKP13iqWvp4c6NyjtYV4vOl/A2VzNHNQkE5IiUBfZjCY4kbr5NwivhETDb10NmebRQrWmIMWG/7rgjuci6ylujBhUBTeOLjYajsY1W9zwrVzNFFUZQPqyF8sscCERKQPERixAqB5aw9a/FYD8AVhgeChwUPgDDER4QCEpLCsITL0a+VAAocH6vm+p5bfa/1clarq5Zooz1rFQCEkQFRFY6707mfA64wLKAYCVd8XLN5godLIAiWdDkq8M8b94dpLstPvQ4OACACoQAsZzEi4P8N/Bzj50igEtDgCACEIz7ezdMI6QR3t8DPagmWY5BJB/fafa71+4RYha3y2xQsCMNcACJSQ0SEXiwzBg/WW3rInM9a5zurj3B+UqZ01hFpcFtw6gJDjyiA8MPHu306wjS7WnY52cCvhofFFeDzhxW4ugJyDLLyawoo4PXfG4X1wol3gRCrpOp2hni3b5+RZ31Dj8hrPvGTDFiUcDvEYPkp+/yP13n7R6BoEwAgDAXTAR7xHX/o5zJUQKgz3XPwGg/+4t7h5/N5zt4ahZVn67V4t1856ujzfbyO0F2xw+lpp4uyy3sAFWqRp1exj9SL+wTtOc8or7xbimfb5V5DFecYoPm1SgpAj2NS0cgOZ0KyFe4N7/uiKerxeT09Ftjt/qr7KA3HdXJcK+BJeCrcNm8NWQI4e8/N3nteiBAnI+wJ5y0O82/4OcRPajxSxzCMoCb8zUGgrKDnJLcYpeeEE04+dM7siO/zbGvCEZ/3/ca3GLodtfUHPGVDnhLwaONZbm14WTiAsbetZW8XGhftIyz/lv9xiOM36ziOE2TCr1WAJgC9LsvGH4I0w7F/mPg+z/klyirvhW2E1PX03JFbfRmP+v0lv/ZnlwiAR+ZB3CpeEKpPrRw232e0o1KOwZjwt0eB0qAbsqOku62xEQlYr3vpe5RTwhTdF4udHl/SfQwwdU4UTggApC3xgi9EJ0bfVvp0Rt/WuCIB8HNmKP/7zyk8gggl8Mn+coFAmYAejt2m6GHoYHabBAg/fF7t0Ymuy9LSYutO1NZP/p+c8l8BSOMStxbPQsemL9JHRl9sCZ//8f8ZBSr5BNX8HBBQA3pexi2/IL0uCxJy/B9CkoAIR0n13+rZaEdu+aXosRM4HPuzK54NkKbilnmQkHxGuy3kEyzN31wg0DSga8R2bXQDZkRKREzrqZOe+gxYqojq1r078G87Z/j7lSYkleeTuIllAFzlVuElLg2AJWK9pcT6eoYFb3w/AN3BzoKwdFdbLoQFs79r2y3QbQmEKc8mUUZ5ztzL5ficxC9xlUr5CBghLecOsc1YdDlkraPbUQNn7em3jNNvDwB4bG4KHouL4XJ9AtHwa6p0XOixJbtdEza6AiJEBGIFELhWMXt6zm8jnIJdvhg9dlpMj+kxzT7x1lfZJ97+qsXwCQTm+3wxAF3A1tnYsIRAGhsaGyOaJJhWBUZCER93KsRjw8kquqmiXX2+bi5iHpI3MaTetMi+dgBsnVlykm6KHcvUTVhUlxVtVHTy+za0QILwwUfAMLFrgTYMuZhwtNiyTLcde8oje+gLcrOLln/cgpKH3hxiD701LKZP9y3Z6aPosSlISKVZkhCpkO10HbtcF+qVUvV0vyobXpVvkRFdtgiFbOBgYDzg5tcYP7eYPh1LbF5aZ8Ka3uCIsD2RzhURKSVCo2UJRBICwim//S6EWQWUCEaYftLWYxGCZsmSZOX9o3FheWo0vvzeza+51/dc88MN5Tq0Te02avcmWy/LtoQ2eOWMHdcsI758wf6Veu1iqa8nfPBpohPi76KlZUqA/A1EndhjtEmPZOojyzsut/uUrYw+JjbsKRn2Twse7K58uHmyVPWh+EjwROq6T86W5sm7nv+S/b+wsgRiCZlk/LBlWmalDob8spBIKORt/x2vY8fr4bCIWbd1+70+/UNv+vLPyE82N/Dg7Y8QfVzrV0hdd17TbrWUiFU2RMOkGXhwRFkfvraJED0Sn/bUp3S+9CTLMjf/3K8d8qPvU8aT3M2JkLp5UPkh18YZ94nTJ+Ar4ANIJkviAEMP678nhoOKdhVKk1u6IaRWrs+Dyg+oj89SAq0UdmE/zDLNyA/cYQd2zIk5Z7wg8GqfEScaBNH7/Eb4HgCoeOVGlvOB39rlpPgbNJuWWWm7tqbyxQQlSplkYbvrokd1B4eFJgy6nHyRND+kCQBEkuV9PNvnf14FuBK4UqwzBzAdmRzwddAFUhs5/Effx80+82vJTpeeNP3pT2G1Eng6CT8LUyV0kgDAVIRO/AMAD+GHQn/IPamJ+V0CUyVTKZtzBABTsY+ADn10CtQTTvg81ADgZfOXBueEmwFscgl9L8GeeVdGPW0X3hUhbVPobdr+pi20PFTabBaWZtPyY4X/hRLur4X0CCAv1qN6VLO1Sgfrdm1LrS0Li9GnZ/Ps1Lcp0o9oK0RG20hwpq2sDy0J8LDffgtAkxLuX/7oIVF0c7qFO/WWX0w3dfOMqT18Ct6o+6RKjxOPnn6FRIhNEhR8XVTq6z2WJ7hTs5cfR6Zu6tO9OHoU8gvMQzxMtSRQoM8bdZ+gVj4JIS3X/sGlf19AfDHEghJOujnNfAAhbZMwpx5gcdYEJf5AczLSLEm0ac+XTu+OyMJnWYEU/k8m/U+qOVAliVN/gW+pUHHiMb3yPOXvW50+dM4hZjss1j2GZ+tshGmAxNrE+WlDs/SbraRE0l7wPIRrlXAI3SAilO8DuM1kHQwo69umQgcMbjNtdbABTG9Wi9Hnaz1cAAAv/u7XJwBvH0hM5ypIKMLHs3Urq9XSB1jbtLq+jaQNdiG4UCDRxFohRpiCaxIsRgUjyoZV2TBp16Od0eDhTdx5sk4VAkQaLCKNCKRDE53TpkT8crVP8T9vubTNLbTQgkzYjrbKPvR3Fzpuyh0WC2RFyzJtWtMWc5GHD21aC9CH/4lfqPfhQ5tQ0ugWmu8bJAC+PhxgN4Z2MmCkEPqbZhe/r32VXUcBRnYAHtT4jgngHQGU9Z8o8Zy9NarpA8Jq4IebquKeNzGjxOR+8vUTpha/i4Q8cHsDqyEyI3E04GZYR5n1Z6j+G57N/b+j5GaAh8mmAe4UkbcpzipWnXkHTHsDtx2tPdKiBQuGBxDShl6LFPxQYRpIKGsN9G3RVvFjF6YEi5AQ5ivE4Xd9HaOrzbTQFLLN1fV9ib6OCxFGtsHjM93jXLHNFet8yjsRfGi44iNSgSq6bl/D0Ha6ChipGFkNblmmDooIkfIO8DABeAzVvjyb+1MPQHmLMiZHs4ffjuG3AQWS3yMHNKOiiSprWphAAmVVU6IyU+J7PuJlAAlhbegdiiTXAfDDpzj11TTld8nmo4yXly5ATjTaBtpEXBDirsaHXMfOw6q9Im5NDfAYQCRXCVc7z9Z+YOmjH1J+nM/BqvPfkOG3QaKeJ7cJMHqyCy2PUa10oFv5wCx4OpEARDAgrPrrixfL/7qWD12aaJ7gugEU5yNCcwX6qNf4UAB++HtWQ59h1aaZIucloElBtzJ8X9s22myizVaMvl0ufEN4TJNI8p+5EmMsXc3SxPc0wfcBPKZJaZ9gAIlrEiT4GVjKlR7jI1hKQmnL5NewNMGVmqOJKz3Hb/K/VpwL",
  "doro": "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",
  "doraemon": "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",
  "no-face": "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",
  "totoro": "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",
  "mochi": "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",
  "spark": "UklGRsxGAABXRUJQVlA4TMBGAAAvn8IpEA3IkiTJbht198QOED24/31FPJYANGH/RfSfkds2jpLTdnr77hPwj9yDLQqrqsD+hFwFxNKhsOgiOxQurOLaoDCWCGut/oSIzS7pJiH/tBAw0ICw/57deRFNCo1gP0Ip88RYhx0JRj9CKmWitNrYdSLWwW6E8q4LwG85E2ClBSOmhdJe6LS9Fz6YBbxNyPKhx47qnxFOG1WcFeqwA9I+ET6ZhTenXmRuB2qSn+K00DLCtiXEXvhsFt6ceogJpjO5gPmdEDKwGzbj1iwvEe5P0mRyBIT4UkjATGamEO/I4luEiEOtyfgoMwHZsDQt5Izw6SxxjxBcBwnnzpaZBtIaHQk5IjafPoUsyQ0Iv3+KG4AktSSceTr2JARmqpoSAntNVZ2/zrUjFGChcOi1QCAaEkraXGVgBYhggUJEV8K0QZIgqyxVRDdC0ioXbNgmTJdVproRIiCxzvacUI5RnhfiRmG9TgiRVae3I38s80LgWvh8Ft8k3GHi8tIPAM8Lx+WeCJJ3ZcF8Fk08m/gKYezjLofQnK3VcvhifbNZyI2kAe8D0DRfILQBAzYIIGDPFumLLOL0fgS4BLRtW+7XFNBGPS/k9Zmj6dyMsROOkHZz2NMVMXVevVAI4MYss4WJ2qQXCJ/9g0X8/zcWEpxtb9vmQSAQTNKhA3Td/zg9QLD3+rs9CG/TdK0DQFatvW10EcZchBEivUdT17Os788sZzXMA/SWNr0CR5IkRVKIZyPdK+7/TyH9LBe7h7IWh6H/AoKCA+0Aw/7sX2f/ukctfd/owBjo/lXlTNev8q/hYa7fdbvRADHgHHUIghowJoIOiJGypkcPAHgHAIg3Ri2pl/omjJT/HwbfUqdBoqACf+EcBSoEIxYtvgeDeXztRu8vDSNUAqPACM6RWiOObGZ183zXVTGBSmZUscTIQqwwewrjqiu8mjCTcwVMoIRNoAQC1AioCQgol0KuYQihAxg0Y43ZT+hCoAWD4ZUjEJhVlEAJETCrUDOriExA0IAtzOX7cYUpwAigAyJHHVMR7o3B7fmpYsNmJITBYAQ89r5ik3l/XCSymRVrDG+7MTXhrMo1TBsbyCxjTQEIEUid7+9SvF5lgaFgAKu+VErWPACAzpVoXngBw8FY3URrnsoNABnef7834l2kFir6sBgRMSbcJ1iM31U5CX/nqXi++y/UYvAzNnkwmNdF/bxITNTf7yrIqVefp+LbQSrcWD4vUrxetvu5qZYYNi2YZiH187XajQEgdyCsQgUKbkEiubXCoI65N4d5jcmtvYq5d9gS8pxbJKhhniEXttjJHamGScKx37XSHZW233VXhq4odczZE7XyPktMLl1qtf2uu1LswqTRRItWFrap49ThHOWe2eZqr2UFly+nxqvL/nRoco7o3JvzZK+Vmi21Ftrgm9AGGIjmkvNeK1dbGybFMbVWOpdBa6B1kAfNkPNyz0etbkCKM60gd6K7DBaaS04TqO33DDZ3B9gf05dvnzrPg4FA07JyVHAL5BMChjvwBiO3bSNZ/392ZxESz5wjYgKonkp6dkOcyUqoe6iQfwmNCmIWSDrNZXIwpdasttBTGTe8nmaSj0fdNxuJotGA/98qy23zf8/MpSWttDIksswke6UIIgo9UZg5scIMZWZmZmZuzXaYObIlMygWM65o8dLMnPM+3XvmgnbuaLWl73pDet9TjaPW8+yZHE83rXd9r9e3YK+kvqmauppxfYJy5qTZkCrpWt4noF7Za/eJSS4u2raW7W2z1nk/+H/rl0wCo4zhRGFWXGZmbq+ZmdsrJtvJVTF4yczMzAySK5nF0v993/ue7UeybdW2bdtKKdfW+oDFzEza5r31Le2IUAgY51ra3kHYEsdhS6iiysw8cUDvvdVMDdu244101vg6xdi2baRr7/6ybZtp1ra9Y9tKZz22bWPbfptiZ0oLkm25bXNQRsnwdtgXT3xG9nzS1bZNjd58I2kkLZmZmZnZrh2GPYF0PoJAldNgLN2FmZmZOWa2F6SdGc0E27l+KfReLsPM3KViZmbmpHUVPIGkoGzbtmnt6evce/A324rNmwewXyDVr5ZSWl7AKbuoN3BSsm3b9ufvO96UtG1Pm1fv+32S7ECZmZlhxB3hjHHOG+hSenUZXQbTkJnPCf22k9jSJ0fbtjVWnu/7/0kGp3J3l9rdZQOnwtYAHRfrcIfe3R024O7WJhlOvpdM2qZzkHsKCAyZ5270v+w1k2Cz0Zejt/x8u2H56R219DzKGBmlz1MnOJgrZiehl2KznYv2PSQvaaBQHpeZ50MvvGZbzG1XBumzVTrYGSrLi/WyK8uhxoW2S417YLQK1EYRF8I3DrHkPa7UlkRBHFuxV1ulA52U7vPU+c4WZ/pYtLI4G2UmkquaxAVXkjvMoKk8Ljw+ZAQvVol8gGaxkPPS7tIkWKbos2WCD/p1RUkbs2LU9q2q6pljDvAbmikJawWACmKAuBlTKoPqFE1oGCieT/9pddo781CvIQgb+Qz6dV5JGzvFqO27lcp9njrKoW5NXQSsqMxPrS4aMRwwXqpkk4wVgiGAtcAgvHSqNWIeiJA8Ecdeg+st1+mVPart5FOZn7FU7rNn2lSSBSWZliSWLiFHkMwYQghHFn7H7rnPhZEk0u8S+9n+BNbEw7opJieGSgOS9og2ZNQQNPZpz7SxTOs+T3vqJ9IqJiXJu1ostVDeEwM+8tq212Lbxe+lDc136JS+l0SIct7L30at/H/4rvM5uDrroY/nZafgaVI3Dmkcrmknr1dnhD4EJvRyTTAhulS71iTZNSSiHf4gJ879yG+qzWM+Op8itD8eaMrC78H8rwzM/QibDn9wOvEbMiVqJUnexdrYF4FdaHamBMsGfY5Pt7K2LpNAPnJzBOMTuAtimVdjjaMx5kph4xtAr3MdiiAIDcI5H7TZ+64paKxh9DMuL38C96diTiFWzJWAy8e7l7NBn9MsT9I0JeslKgwWCRZq4+aaT8FGfEPH4x2b3KTk5ThyqgrqSIxESan3c2hxDCDYyG+T5/CJBe0vCkGG0UydKupkMZ/VXBlkGsPnSu0cTaIN9cMTraSLTJwKLtLl3HQRc76dotW0tY6CRfzSMGKOd0SECKn1c4l6Y+G3hIAu58pFFgo4pyCoRDuVBH8uC/SZ7ZJXeBfoLiKpOR3guTHnI92Eda8PlOwlbzGAMsGTAwATrwOY8xE2CZJEhxQ3KSlwofCK4LPd8CzQp5d5HlnkvsK1Lp4knSv1ZUu1/7io3fGg1wVAGEAMg9T9ZpnPtLCG24nCUuLTjueS5kdJ7T8sSmpmP3fmlDQld2m2Rxb7cic9C/QB+Q+QMYozJnDqY2Ek2hxLSGOWe8MFXuAinyrEARwGjR4KRY0kSaD5EYLTHqtHJcQeJ6Cg4L/RHpMJ+rRCSIfQmJjCjVGZE3QiQokwwkMc5BfNIAJLDkoZjKESSRJ5BSxz4ozfQw1oBSAL9DnhvQOc//88aqsgjmlWLAsxtzklNVj0HYh6o54KxD0U0AyqT0mfaiglBkMMYOWPAG1OQWMw/0vhc221w7L/jRPeA1mgT8vZvOi841+03DgTYYFENLMIiWfOS7v5YtnPwlmvgag3NCVOqKyaSijUuPeSt0DlV+FhdyLukaRI9oqQ+EZGbodFy9mpyAJ9yi5HxaIQYsS1JAOuO3Md6gMvt7M44F6h1iVqQu1szNUaxINx0n0CBl6OszLgMsSNxnUgxRAVi6PsXGSBPgQqQbh8a/KOO7kan2bGJ6R8hz1udQTXL3pN2PVG4f3+GjundzYaYkwfdjuZ/6bQ6givl+8IjzmBRzCHmC94S2X7+JNZoA+2fu9mZ5WiI6M0Fg0NEdEmBKRTn8SIxoqMwsVfwUnv1pqNVq9x9X88+/169n8Kq096shlhWLqPTPhKhrPqv94W/LQQZII+lGBDZ93MIodFFyYoP0EEhVlAzMmcwi32nXM/GF/1p/HYX8bOVccwcJ8It+A7z1QOZ0HhLZhq+OHFwtNioxHumsMGR2+RDfpgKw/zUpRaLqTqJBEqSQwNUP9r+PvBdzB70SH/Ea3uv09822sf/j2M7X+N/taSpMjn9UYVh6q2MpGMqLPeGxpStc/3Ljrk0urlg7bxvzqVWXib2pHP0QYSXJCh8knbhf9/9D+6NBhJ+YDv+HAST/r495b/zk/6hCJnGW09EAcFVc49LUoJXS6M4Qe2Cuna5xs/8INt1cznj5zGLp3/a0jqMVQ6qSbKLyjR5tktahfr+ZCgJEh63yZYJW0IKoABmGi/VFeMqsrmGNnM2QOzT5RoObVdOp8MSQ2oTFKNk1/UarSuTqAS69mQe5H0rn02aX00JX1euBfOJP2zmQ9eI2vptn2RVlUZhdHCFBE1UG4hlWfiZpQAzKjhQaXk4bS1McCRiLStqKU1sNEMsqbbdtWqSiiMCFOMUYPX3Q+YkQF894CSRYr2wUORbyJBJoAXTeQyH1qW6vJkkgSgR2mjOqvz1aSNtGAyixe9ddj6QZH/BEv5RH7o/1u8qCOXaXDjKuJrkxiAHtlGta/z1bRtSvr8Yj0fPLm1YfhZYpmufKWMVt1cWZlRA6CBrVtp9WXBCA/xtiaGLb7lSWv5bM3CzxqWmaOPjbxurqrMKHGVz1tNSZ+f7ecD4KCEfPGPa3PrY9+9RF2PImCPp+LtTX+9uz1ksfRHRI9j6Cfoh822yy9ZvvjHE7n1sZ9e4lyPFLDHU6Pbm/56f3sI0ZT0Ub3Kij4Yu/vEKK8sEt8GpwEprgH2fz7dL+4q+uQCQzWdluAH7LaOzaZRV/rEtYH9ny/uF3eVfXIB0ZT0MQOzDX1G7D26h+F+YmMB7PccAAAQfjVwgOCgxWrTrdtzNZ/9nqtI3z6j9h3ZYRKPeHkgrDrcDgAAiBHXEdUlWKSd9qpdv2aHSXLEy4WwUtK5z0En79+aI23uUWdJ5TxglzXVPmwXaFe1IrD1yq/PQWeeaOgNaadDo2Bmrgop44ikaaIfdjP01WLUGoONApD0KdGqcUQXZ73JElUeDKZuFTg0iSLQ8Mq5z4EXn7pM4tWKXijQYh0XF9itzQKRaQKzJ0UELruS7nPQ+SceFXxYoA2wh7gHWshGKYsEAAYwWmExjFKDCEZtNUoLTCD6wUXRKgAIbBf6hcBnFR+BR8M+9yDSts8hO08XavKgsu3g/cS7ZzoI3DOQSAOMCV+XlNGIuklNndTUccaErqfGUN5l9E464qLgOYmnpL4RwZs9U1jZ8UjhiM/7qXdPHYTuGVU9n23rmz6BFN5Cn/iU1Md37XJxjDPGjv7adYChNYqZqWuCutlZZucwo12PMemq6IvBYwW3vL6SExSFa30+Jfj4VjX0ef16ps8h85fzVGgL73sTfkWmPUEcO2//kRTiJPTarTGsDcZEGOPA1DGkxhptmDprgzHgjCEyBochjvWE4vFVGpsV6D0seJm3Ps2r1Hir87yXwfsGvyLYE8Wx8/YfVDkfb32e9zKYWZ/0yXOrWiAHDjigvbbkYhura4+8m/diMBYMpEAdSDFYDGBITLhBne2GcLtROsVEQ586U/jyDi7eo7EfgLk8N6srM/ncqp6DA6K90IiPuvbAu/lK5fhU8hzXI30ESrSW0g3ujgLQiXHxNbnbrsVASgzUwzJlDokpb2CNKxNpQVkDaxKIGfzIqhWntHjGtPmD4wZtSv/3lSIfDYurpY9HN1NQTgUxJk4xarv0AIxEqY3jBGPqGNPChnfptMA4jNEpDIa66Yy1/8Eho/zTSjFxauzTuwoAz26+MuTj2Zxq6aNrxOHCyJlOOhJpkHIdbqjkSGNDyxjbCRuUaTnqpkWdlrGmZULNcMbgeoHBxYZObEhNnWUN0LXGr/z4SF18UDV9BNbzbCWJlHjKhVfwtxzQNx7Es67CWXsQiHVQ3lP7UvtTR4IjUiaWFnHsMEZ3PQ/w2g1GPgq+5GvBRSmTxgadiGN065j9+IuP0hMOAwUUIQrAiDCjJhpHbKhbp6yESkXcn/rsqQ4LgpZuBJOCjtB70ad15YVAFwVfbiDyEfj2tUX1uEHx1iniGOL4uP1x6l6Rc5Vj4TkAgAaYrE7a0AJwW7UCoq0pFtfQVLgR4BqdrA5EGGGS3khPfGyXTHhVRxoGZ6RrL/BRAa9964YhHy2P8vetZahjXBzjYvfbniw8hjs9hy7qu6Ot4deeYjJDQRQRbO5KpVhKwg8iQfWyVW3pYAFXCweMVX1Uvxi98QXvMDgC4D4QwUs2CPkIFGv8mD9ZRToVh67/4SP6shtwl0fws0s8qkXEIgwpYLJWaYOVCJsz+gQmq/ugH2yNAEsNC7SAtBFe5VphSRpO9RHzI2nEjtSadEnq0IDvvnVDkA8YrMUTJkjXTRoY06JzwEPA5T3l6KKC6KZWywAW2G1zJdd2zS7gaGclaiBo74Z61sICDgM4oJ6l4SZZjGU/KgiudzpyzkVfGbCDCveZGsMnV1i3PlfQc3zCpOroIyMbTDAfp6OaMWnNmPc9ofkjdDZvB9vFRBpatwoBaKWi7xAF3zltgZdZsMBIXKNdtsYtqRIpABFxZrfOE+9FQUQCZxsIdCl6mlNtfJQ1AZ8r4jkWPcupmj6ByUxwSktHrbozhs/6YrgSR0JFmN5Cx7Ra5e8iQck6rVwXmsYRDQAXuVDaGGytDZisgwUiwNYioKUy2U+0ApQ4HKnLB/Rw1W4S+QSFde1zRTzHHi7b8cIq6UMjxqCtDnWMigzG7Hcafh84LBnWgSVtAOQrsJmHPBU1oBBcnUF5Mp1quFH2QNF0BBkkWEzmZfMgYUhJa6RL1kC6DSeRT750+fg0JuBzRTzHn+FuDNXQp3+7dUgwNIvcxNKELEYheVrhP59rlTrhCnhE1IZ5TO1ZQsHAYPQy6AEesEliC9EwwAWqLsIQATZrOQvhbrimcxZtYIFmFhinoFUJ55yNE9vXwb/VcoFfo2J4drpGoLQi0r9Ya0zQp+2caTsXTcyHkA+0swBVtk/VnGP/4r4aPdNV923/lvlB9fMZMb9pOCttL+E+AGBBpIHrGNIzEMoAyIuwTsMRZ4ONgSjhv3ULXZpmdi0PlvLrGTUARroZwNoaAJCRcIIAUhwNRl6X0Hf02nfXfYIx+RP2IbMqAmYn4mMhK2tT2T5Vc47BSL5a5rmfQcyCn6mCPlzdVbmcI1iR3wAGHgW8TCxaBBf+4rmphTPGJMsRNYclb2lhayYzOLjnl/GAz057nYrVO3H6I3XKkQCiEhgOAEeEyxwA7YzMcIB6aGEBuiw4vvV855zLjFiAxZHwZOQ6zpDE8MAbhyVX1eCIk78RQ7sQWPIDFe/jksg61zYT8WmRQeZCjbRFPH6fK8w5FufrfUqL5m1rv5t0xBHc/3BR5hNVLR+CHybw8r1xp4NZV+WEE0FOJ8yYNWz/WJtrPLGvawIZ8yzAzhodKJAuaHzUC6fDPoEulAPNnz3lJj3yF5VMZ74gM2Urlwwgg+x+4DMX2G8bXXPM3VRY40kXtQhYsDXKGlmeLKAWxRGG93/SfQ59kgYWF5Zn8U9eged9cnrJiyvcBwuNkqrB+H0oa2KZuM8V5BxFGiq897DH6vbeAb/8B1fv/VRQ9XxKc7qpcO/db9Uj/u4XTuOrhncXReo1AupBEN7/tEjamcup3YDJ0o09K3zi/9Whx/fudkvJ15WjtnjI5XexzzdRVP2R01S2EQu4kFMEtO97DN/yi7ed+uu3nfd7N53/Uzf1gS0emOleqzCXc4ECLFrRxuACEFA4jJVaKSrHymPanN/afOjf42tf81cK7i0V3SrZZ6Nrv2JViyQn5qWAGeeidjYzpo8taxIx5ZybmaDPFeUc737r3iP+7vtO4yuGd1cvfA31Vyzno2g/Dv5+ncLHKAaFhimPwF43snoxBgvRd2sVXqUc9cY66sDwkP95BKWPaehfsCUfNYvoI15ew8haAICMUVby57wQF78UzhXegNxnqlt4UXPbBQcxuA0LFjIygHpkrEY45sgjIZzURhP3/44VyvaraJ+aJTnsWHHEceSDp98Uz7ixyBVyA2w2Lh8shwsOVxyLjgMxdsI+k2COQ/+MblEV5njw999xCh+lCAW6iCroE7jksuhq9D8UHprOMSgCWrRMi5YGpBHzgBYOB2x+53v0oW/FQ/5qBfmnoPAi6BPIZKMh8K6f0UEflnMRmzGj7oEch31YD/smNHDOFR/7GXJeOiGjSqgAvu4OhdpmRA2NsoiNrchEBuZqOcLuFI7ovWogYMmtaJ+8lae+/1e8pw49DgD+xlG41EVj+wAcpv7R7wMADgsiTU3YZzLMUZ9EVZjjoquP+h/aaTdyDApVPx9QaPraa3PUNPW6MdSNMWDRJcgA2P8D1avUZgC8quCjkIReqzBGL3q/dxQAkNUBW3b9/d9ZfZSesDaFf4WcgEySFV4+BB7/nXHWTbAANMgAGxkcjoYYHoEwbUcyQUX7ZIceQ/gj4FdWMT4ffnXwqwoAAEcEJpuozxXlHBuNtT6NauhjNcPbNUp3sks3SE0d18I6FlbklNOWc4Fwg9F+X0GXKr2+9DkQvB/6K1LXSTV0y1tjywFfhEQuCv2ecTcW2J3FsOOAL+A7hv5TELyj9Jckg+J3bPmOpV+Ec5FzFq1wRLiWwyFBAsKUYhCHCvYhIi8Ann5Yf+Noccgx8bnvARg3hk8AshjnHHAc+KR/RXx4iV9TgiiamE91meP6gc9OzTQTED7xdjBGujDGGYDMZpmdhoHgnR+MvNKfw+Af/F/hr24K3or8DlSkR+lJeoy5HNr7QViwjLEHutuDU576pdI7a/BX/y+3X/p98PZo63ZZyyvlwT73y2aQwTQAqTNJHS2MZuB7m9OK2LWtgn1gMPEXj2Lk5/7rRyUUFKLPfS9+5XsAx6lx+FhGvrzgOOHg1wwC/lzVxHyqwBwHf+3/cldrEs3RR1XRZ6bZTEtUk/qdaGAMroVzvDxxzlmXWi9Bgl5JCrLQThnVlBENvI7I4RhjD+S1EEQmI2SAtyW9RrDWz4hFruGciVyWZZlrGOqtqJ1ak4DPVAKKkAyNSvbJBhKv/4tHBfy15wGJskJrGEWHHwM8JXjB2D6v+/NVAkicC+3MDBxbmJBPNZgjo81x/cCnXWJo2yL6XkjrJiREZsmGgwBYlEAUq3fUVC1p1f5NcB7IpDf84IxbsyMsYAWNugd600zzVW+QUT/T1GvpXelLeFV75Y6yrQDAthqkkUnqOOr8XImaluxsU6pyfbLBxOsz+KEdgA8GWiT8qir4C+DYaEyfYxUcEQDTloT410RwJJiQzxXrHIvgmmro47sJvBJYtuQV3wPqugtjHHXpCRcoIrpAnwjA5pbz1Gm36Ede7lWoUm3ndnVIem8MvamKXecvsWqhJsBuwJIQAbtX7+D8/fqRrkhKaTBKFXaq2470RsWogE66BS7cBnbviHAtp1OOFEuprhSGC6rPKMLmUAX4BF7bbUteG5fPQDSAJDrsuNbGgab6UymWw8E//CPxyf8sN6ZPBMcCh2W3c679a/IR0HTtdoX7VNQcr/h9/MgfLgibWslrPkXZX72qoxTAQg6Q4YN51JOfiwIYQt0d0xL9oO7o+unwHqnl/1TDk47dj7JGWMgQBZDx5KdgGDRulVGyq5dc3fMnt8kcQ4Ne/rQnFSKmycpWOHWXSGBTC/80xbogfU6p6bkK8PGHS8KmVnJvXD4FQZz99aPx9MMCy4DACbLwq4NjS7fHY/ocC/5c6tjo/5kMyroe/U+PObZ+Lat4nwqa4/qAz6YSk3hJnEpBKYUp2/90sNoCwGnhSso990k6Z38MAC+RH3W13ki3cjeFf6AuejcGx/q6G+BclpGN9owNjPuab61BMBO0gk0Eu3rJG7wnHBUG9E86a7++4SicrUU7kgxRxkHkbiK1KQlF94bBNHO3VIKPeEWs8flEME887bCsS90A8ANcZso+t5ixfP7sVEkjIUJSkbOacu7P+F3GRaayfSprjlf8PiUUpHRJUr9UisDUU+omNQBxZgGbwaN+Rv0AnVCjfjAABTAA1lB/72ZcsEdgybAANJgly+DCQ/o7Pwkf3FhoFdcxHVDD6NX96G//bAEoNNIHMkhdSj2xBkqgYNUaSnmgEnx0xTh9EuZZt8QNSyHwA0LrwZCMy6eBrUGGonAZYCvcp6LmuD7g88ZSKqltKgYkQYAxDiNdOIfJ0q1RD+hWRMRHvl2f8+LoI7qBh1wRDIK/9+M1YzTlyta1s4Bz7XYsgky1fPSSftRovnwILDqryCUGCCzXdhHChGtak9QT6vzIUKDENDlQCT7aEOSDYort4/b54SHgdrcT6lnaiBjbh4zMAQBu0vhU5zm2s41VyOfqHzJi+dEbMSb895msgxVkSVl8EAt3MG+G0kYDZ7X6VLx5WO17HB/96jjy45HvaD/rMXrCD+J5j0YEgC1bnQBARuZOuR1Pfwxe3SgVjnkKHvfDRWYXXR0L9yK/kD9q4JwiLADYFEc9gSJ6W4PpnKoAn5Jhson5WEtiATcun6ysha0BmV10vRbuV367/I0GHlZl+1TvOWaQ2MZH4DAXf+N+Cw/fY2s+KAKsbtDiTlo6InFtuO/j9KAjyC9CwPRrWHNWJ3wyzv96mCxdfKZW74Q/ACLrIgBXL3vGZp0DCIQ9/jH4g7+PBeex8nKZzO1zk/Z/Og65IwAO/w484LFwUUxKKwBGqJTIJGvXL56wwycfwKvWtc/F38DCw5ioj4tcPYLQzizGjcMnUkGSIYrM7XNE+/8QDvl5VLpPdZ/jfR+HquPTB3M48TXPWfxj37bnzfe45htBAoypG8AC+z4CS58jAIWuvcYe8/phxf1T5gBgjoxfy/BrstjXd2wFAI48Vo98yW2/7t0R+kxotyZYYOB8LDkYAEDXQqW1MjJITOjPT4igqDYrRf+JB6348iPIbY6L17XPia/B4h/7vj1vhgvQhHzARgCWBH4tOBwdJ8p9jhzqkX8Qv26IkE9ox0bGwCktuUWTwqdC5rh+4MPBue9ZFhzUJfdgKNEsIsydpLEh1RGxI7rfHVce9qOXsADw5Ddjt3UR2NqMc679T/5Yv6bjiOjPVv1ZKwL4dcSbf23idVHIgagGsLd496AsB/7Sh9z/29+SRAhFOwA6SGKbYihG2zRYfQ/mHxR6zi2s40OKZyfuE4B2tfCpwDke+Eu6/7dHpK1J49O8zx1Xlv70hepzvyGhPitP6Ov/TWomf63SrohjaYxcj8GS8ODvu/Sg77oEQOeEj9Tpn9dsI8vIyAAsxwrgB+GI6AgEDTKxyLKaQhkAesADWw8H06H0XX6KGsBam9jhgG+5E94ijvsnrP5/sYuK98nIqBCf6jPHeVdhMvloQddO2epzvyEkrjUuUC6QKpAkkGI6sSOOXR/AuizFdu3BkkNasE/eHKU11pzRRSegW4CzCRkm/MyS1wHADzwZGBdHAFn4WZxFCvecYv5QXcgH/eKUN/+CHVGp0dOYwRFHWIqXPCtQLVD+on9H5fsY50xl+FSfOZ78hppUPgFy7dPfeaoK3W8IzBA4D4XXC4y55jZM7IjvCWhkOEbZQUKj0ZgFMpQTLgN7BHEk4IjEn6myTxYoizlGfRZngB01C3NWKWZzir03wuFI7TUI3Cww9uZ/w2TwoUFF+FSrOWaTxsfaqnS/ASo9zepUq9OJHc7tqTzKuVGesWEhI3MAQAIhh6hmyRCr5jIo7xdncaYLAIA2yIM9VNMFyHWSDgOAXwDW93wS8mgPcQU/RxnGPi4JCghHSsy7OZHLZDOyzIzrmaUobqmZLB7Fa5YsG73+rVmMrQHd6q4DQUyMI3nBCsEL1w99DqSu4OcosFngf07qSF0cxUn0vogc5ZwpW78Nx+jPLNNGggXCOx5IGglZlmXl/Xaolh4EYjDrehRHNtouUIlL3Bl7xHfcPJl8GuvYp1rNcZZsMvtUjTki8CdfD0iypAYPpt4XXJunGoAFFFXLAFvbVvbMcjpjlB0cGdk0s1DWL8bWLC1mmaVP5dURwX0UGBzp1xwS/5VJ5KOsde1TpeaYkdEnfvTn7iMmqU8VmaPWeTy1Y0oHQdTBOT9aHj1TMeMC0AaYUcARZ4a0kWIBty3NDJZ0W4rFZOm2KJSpRgsza0gaDufcRk4gVqWcTrkpl1L/VoDGeRuGfHIwhVPQSQlnUpKac2eh5QjPijKA8nUc40ZZtyarA2EvW3OZwdYAbFkzmGYVdQFKSQFrzkTnAHIDUzYM+QhsUWEWXxa5GUdqp66f8tEiwLU/G5QyMoPBwWgSZTImM1m5WIrJ6q06EWAj6FJdBvONZhJ6VpdOcQxAwawbNgz5IM0XfIs6njBpLUVHrmP2CZYCXpMT2ZwiQKLMjPJsg1A0qFkAzKheYLIUwBOv+NGf58HgHqhOWkupUz9NPQvwk2wg8kHPuIcHgP2CoDU11UriKI44XnztgGNVEa2j+nlwIHg360EBU+4md5Nz6f2ieyH0bNzDlSyf462vHWQvn0OWDzeV5GoeGLjEOYchxeFOEReiAeWIcRCnQpEaLKk1pNQBHeEAHNhQB0NMRPyGvYP7phzWWBBjOwn7AiReLRybVl7YNE5I7T7oaRnyPSwOpm7vOBwOUhtHOFLbQQJ0QKf8z3atp8bRwjhDuKFJ67RwJjGkNrWkNmXG3eRa9dZCxPfoKUPYgOSDFK3BV85FMThcyCZOwjYdbMeaxKaEbGyHVqiXSaxxxpnUmNTgSHE46hgMKU2QsrWADUo+BDEbLg6KQRDddv31KZqwKSasRBSH1mXZCjY2rNCxGBc+Y5wp6xVaxjiiuASWg5EXsoHJB5EzcBJ6Wg9pkEjjxOCIzFqZaPR1mZatbBwhl441qeEmWraFw5Da8O7eJPHx1HfBL7LByQeJm7We4kLwtcGxUSeKE0xIZow1aSJD2epNbXjf07EtbMvGrqyPCRs+VzxFnGHxSxI3swHKh571xWLBiXAi+Adgf/QgYl+wN+hjp5HiiCMJCK9JhxnNJqnTIq2nxqYmtHpvIgrbmAGwHF0gzgpOtl4N/7pnc7GYDVI+4KVfiv1GoLwSykciv6jma9hQ5YPAutVXnjwu9haB8xX006SjQMY6jECFspu0LtWyeM2+x6b/ApPCR1dvVXjelXMf+AVg4el9Ha+b67MmI3W8VsmNEjtezhHZpGG09BgvIMf+XDAsJQLHAdiw5QMAenboLb18KjCQ6UOvetADd87tBTxE7IgxWpDWMTgwDkOLtG7QEQYXG4yfWg7OUM+mIgT+kpqPCayADWU+QpoJDGA++uToI6N5SCIXO1ycSpDWTVJP6wbjRGAiQxxnqUnLepm0ng4EX9mYpxAYUNtg5nPg8ORlAkkcAD4gsSSSyK1NKpRO2Ditp/VEunASAJhMkK1ZajrCrY1JpJGMpM57RQ8l+D+aJCZbNMtlad3nkH68QTBzE9+zV6vTIQQUSSsysTOOVihhG1uzjLiY1NAhHQHCn7BH1IsQOJPbdPXkirdJgyvnPgcOj0c8jGgYJhDhvEJ8G7fZuOz1u7Kk9ZolFqtmARWkJjFx6L3HprEzzgQTWkFjGUAgP5g7WmUUBUWxQPEkyZYr5z4/pmJ0CwDPtlpBopXaVyUQWsQ444wbkZBUapxxuNiE7Ebyat26vgPgjDtJwBYNUVASQ6Co8od4Jd3nQIioNLoFlqKHo3PAk6refUu3mXhEgFRZEYNsjuN/zueCDwxJHZNQJ6WOSQykNob02nuOOHhVqSQ6sREVCodcCI4qfHrhWdGzEaAgVtlCW1SIboGl4OHgHPSk0rtvVbr2OTgtasBS9QjiYYl3BK0zKY5a4B0zrY4GsQP4Iv/ib/gbAZhg3bkv36PO9Q6gnhqtDj8/cEr0yUGQaP1D9Y8GjAhVbjwoasBS6xHUw6J33H4mEHDUYkrVPmt3PUv7v47e/Eqtc3tndeP8AgcNuC7WIA7n7/o7Bc/4heJQgZhQvFRXT7/n3/TIK9SJZ1FAG0YDU3/YhYFzwcopFjQCpBudf3wE7pFPKirZZ+ny2tE7tz0sGvE5vyTgoKFStM+B9XgE/v/RHbXWRQVXT5dZ7EnMb60Ghgww7ljw2KA4LIrDMNHGAUORnS/5ZjztPgRTYcikoYVxvZP2mMQFo+7sBB2PiAJCo0f9oh79S4GWaDAQqci3wLTu42FkC/HDEyZFugIk6MbBiF7QKn/Olj42pSsmzANFVprhS46v7oSa1cC4KADdiLenJpWoFaiO+7gXFniTkfUQnxesr/nAUtQJos6dnRSXBgFmqvw52wA4SZUMgEW9+Wjwn+HTgnkCeL+n1YNuBHDKPcPXfDSgV3yk6lZQFPOvEECJ4bRzw+CmfiLShdhZF/kAgkk66rTcDelMp2hcD4EUr3/4fHe19BkEVcbnlRCb2JDSuq4+cye0yp+zrURoBfA3fv5XDqWAv/k9L/lz3/t18FHPwx/l5wD4DdP7wW8RnykADvke9J8BoAlWrbEAZCbTwM7YZsr1RqI0nkl1sNGPXnADXGnzWYGqjI+CGBpcv3bX0glaHefS615EMgXgWi13JwDvvNk79OIdALxbsDfgoTeBUPa/DewJDkIA7H+H7n6TAPBbkQKARkqYGYue6vrOlHMbO+mtfNT/QTkhUHzrBiEfHvXkMqS4+LrYtAKgC4GF6UhKlMWZenrd5dV7xoDJMLpCUxD00Imvi2OiOLtVD/rwF+mECKVLNgD5vBKOv1Zv7NzZ6biOc81A+KiEsFPQSOqpDswbL68EPSVxZk0GLuHHO+76zkyaprdmmG8d6xTAKzf8+CiI8a3XApPE8W1xJw4KUVC65Rq4cy6hoYFJzW2XV/wORWXpHIAz6I7bYkcc3apLYGvDjS8H6LJww48P6J78abpgffTU1VHn4MUiSLV2BIjYivJTSHQ7Mcl1qYmnLq8EkQ8iR6KCzLiEYMLtHd2a0hWzTokLU8/qau1XUWwcNQtUjFaSj+7yxxqXz53XJVXSJ7kuXV/z0RDlY1wdP01/+PQ9D32qOPFjeN40JW0riVsVSl4EHWBri45phTJcQ1kGBAMqnJcyJMoytPsoAGYCkEZOgcxkDoLIuDhNZjm58Zem6SFPDU76GE4Zyw+gknw+ZobjNzU+H0daJX1adNbPfA7cejbCfi78aXr8YvM+vxIf+uviS1+AP8HBzIuat0xrpVJPTZHqxs5tO22HVqwaoVzKib8+f8XnVQD85Uyv5gnUX/25D3gAAZwmZhlE/1iF8qgX/tiqM68KRaNNawPgLN80QkfNZluQrX3NUiOv5etmdS/qPiWByJbK+SMs+w3yx3r8gLF9tLFtu01xVchn3HOsoj6qK5RL2fnr81dZwQckdccy4v5PEvzk7/jA11ittjcS+/Xq6QI6QK2FbrEX6lYeAPjL81fkQbeAIdCEc6IPfdnPzDOAVwOPjj7mFdoEReBPpwCu7QKLoiBoahCxnW0u5ZuDLwqci2zMSjHyWpYHpcBBBfm8bZw+jk6V9GmhW9XX5y/PX2UHHxXi/OY1/t6sLn325lP/fuAf/Gk9hmlHkKk5NeUAG3QYURbiDH/E39xMBVSqYeK9S6ooHpfVzAwuQlJZPANQQsMThqJSVzH4ySfO8A9f9x3v+kPBU1+jB7aKE85GFRQV4/zmPvp7xvh8XOyqpA9xVkV9/LFecGOpFtXD56Dls3F+0xoXp/7u/OCsTbHvbFgRaGMmOQOcUQKBHyhFHQAg3nhxdAxVm3A8avsz1WVIC2ciJ2DW6ILzAXW4utAoNUrB85cHX/Xff/NH/+k+fOxv/cf7n6tjEBWV39RHFzfG5TOSKukDVFOfi4Nq4nPw8rmiLdx3M119ejC1LwhSbscZ6kyAQLEuRvnjjHFpozApXwhFIbfxxy+YykNC5VNd2eQzTSCN6TzTtRejIBEQTlJauNBaXlVgRslB+MqCnxvuFRSjUteHni09O9qhx+nqJzugNFY58bBoC/cdN2P75EUocRXyGfccq63P7nfks7GDD8AHDXE/dT/wotPQ31Zn1ABKltwqcOClAkc4YYWH7hMq0KqRwp1Tt79T6z2CBWh3V6aJNJ4H9hd3S6QudVo4oQDOHooXv/Slr1QSg4C3XcYNz793Jt+ofeHWzrkKpbFXVrbPQyNUoEsSpLGrDJ/JMUer+rxT48d/7LVVxAcAuDUoigG0mcNxtyuIbvfR9bEIiLCLVYDsIPAJneo4EwBatuVaTBnX0ZRWLnK4yDW6idRZl4z0QDWy+ITDwX8NPzMZ5c+6hcr3kUYSOxc5mnaQvU3tNDKBwF0OPifcHOPyqUJzVEEWn3BLILq9q9fBD7nh9ymAxmjF+wTVYgCtc1S447jb71h399sJN5+p9Dm+8pVvZcut6CJ2KwCSMYZveJwu3ouOtHRLl7ZGGZA4E6Ut13ItWq7Vcp2WUFO4aG3M7rqLXOJsE+ciR5au3qnn3gZuBoBAIh5EQjL/n8ng48IKIZ9QA1w0cZ/nPhLj8KlSc1xtPfdRQMKQYDZ/D2YzfuqJ14bnBztAUEa8JqJxWMX7dN3wq7Tg3jcHKHqab3jcTevufnvuI8+MY44VfQgsEFjIo5+j633hKwsgCFuW9KaRdFyrLImmRpK4qCwplmOeBgQWfidjHJPCpx1ScFFZkjYuWgc+1WqOxwjyoMcoBAikCt4YmDuedc0Xnhc4V/E2ak7f4MRbI6RdAlTH+61rSgOvxjUq25PasYunPhJPfDYCsLsWsZU4izWIHCNptZxphVdyyGNEJhQXmUBZl5A89UgtOf0wZhTbkzNdnQaTzif0+tPIlb3jJc5FVcWnb3Ndz5uN23JDvlKZcwTqrIM5Bijk81RqiQ/jgKoFoKgeOGiPAkic443bXQKHKzty36DwmusEroMu0YOi/tY6vN8U8xUmS67RM35RdAoADM+qVArNBxeNZMq4Tsu17FTZe0yZTORM5MLvMS5pFmcAABTMDxxfC0ydfD7NMp9m+DtUEZ8e26SwPHtTNb9IfAAA7nvfDQ++R5f/HN2TxDML3GPQ4oIXdIN0SWpv4xfRZc2n38TRio7768IRNGIufN+DnRaJrsiLzkHr7n5TUKrNBsEyBbv9YVmaX29zXlX5kfmoq+zN2lwEvaC7lAtE9RFw2rX6oA/rIcdV9pkwjcplXMs0JdVKW658z+Nolq/hc67FhQcEfUavmPVBIRqKQGRSUK07aX2cDa+QquFTgkGC18M8tai0kMpHOXXtGjYIb7vc53gOeJq6oMDCfau9ZwWsqvj3dFMJiq6u5Ev8r+FPBv3IW3d32hOlg2q4MJNrrHazru43rTUAQOKvMmxRgb0VHgV1JHaDJaUHD1qY6ormBB3Iuft6wlOw7/166DHd6wEtDBQICGuSyMUjSW2qUyYApp4653AjIbVrQxJQ/Zfh4qt09vW4+Gqx+b6cOND7WXSiqFYznDfp0klI7KakzmTzWcg5hWbCPiNJbHL5+Kx2OC+6tFXxPj8nENBXuFfVA4KuoFDqbOwCBbAqG3f5zrFfXIzOFhcrAcC3L5ph/kyUQEkMUxsHhB+gk5GVG4L/OpOvuCmP7MrCqipNNGA5m0GqsS7uNw/dp04dWPfzQbOI1gQrwECAQIUmdwmMquj0jHePCK2mW91dLE6VxIBDQW1Uwbmzg/OGo6GZFjms6M3lXnthLYYHbfopbTTE6O3qLfQ1ljmcvhYzPdw9UhV9lg3D6aMq3EeF3dANFil76RADpa3bGahpjZNfcqv66HKv/ZAdfMqN0z5bOO2ivurRO0+9aWfBDK/2ga981C6BiwJERlRu3C6ehBKJYkIghlVJNbXaumbSqnE4Y33pwvHa6t64y7/3EheLXHWpPgclPOCJLoYbLhbnNDoCVLhf4NsKjsBJgZVolFc3rEitYfoPJerlQz0NrFal1lzvYtM1r8HVamg9FKbwo3HESUQ2N/Yfc2t4g7rn6llo/jaGNyqMCjq6Zhqg3lQQRaZV1qpMRdGFHC97++Ty8RNVyUdgodYNXNMYnLB6M/mpIvAzDaynC0/tDa42QUDPTPm59rp8Z/72onsePjUmDnN9xkJFCQ2JtJ1Dt9wyem73Cnuozw8eBAD+fvSYxOLLV93LQZAEIgrGkhISr336YZIqNsGwZvC2PoaL2AwyMVcsfEdJHH6yPjAI0M+fiRaguZ7FXtf8IEiNmVxNcwBzN2cAtdHm6M3UPYve5TB/e8gZOwKQH4IGWR9aVHjxKatBAP6Q3RUccQ6nGAyCZoHyqekbpldsji5dHbBQFNQw6irtsW9v3tYRUYPQ9aTs+qpLOyvOnWCBxRqCPffuLViqrEdadl0bjYGVVp7TT/aobrAaXbI+WLk5GOn9H9yAKGZC7PDKjbgNp5gYRGP6jOKyvQHbR/VZoLaCLm2drD4q+ZLBxmCED2o7/GB4rP7dzZajonsTs88Ww1MNrqberWHxvhWACyVCIvzUJQ9de1Dir/7W+/3j33q/N8Bl6A9VqWivLey9pf9lBGzfqilBFoNj4V6sRKsUAPBbXhCnDLHoyh1gVWnBAE8IZBx80n6VmmddQ7LS9qVMgcihVTXVBDTyJe57FofeB/5QxT7iMxrvQS0C+WHa64r/0qoBZEYJWwPmJBpcI10ojk79vt/+ndXEOcaXlV64ZL7TVwu2JoqKRQENZk1Gg9WXpv4LR8NdzM2baY8FukuQ7YVywhcIbBKYX7kRmMaFlEp56IYbfOqGUopHHMOHBYsBz1CPVCeoPfft9W1vxqy2+gJWX9x57+BjqftGnCke5/ANauFSC7cwZqPBXSw/p/3Q0QwHE6xAj/gKKKVGmrftslzjJyrZ50KwdcI+qy+o3GdhtBBMZh+BZX50/oQ+pCk/VWqUAjVIwH7UJ1N7IOB9ELNBKhXLABEmk4iENRcOBi9t+hUAnKMu2UGAZkoAoI0BLD1L/LVBQPKSIfFjQ+h49Nc6Fl6xkyskrKnoSnlDENSuZaVGTQ4QSFnTR55D++fmoEsdv19AQeUZ4Fx1vurZvtC3GEQgCEWRhf7GOQ2/denpulf0YUwHgwus5xm//7d/byXxh2o48Zq422Inp2rANh0oBcBdcXv5uYPB1fTf3wV46kL19TdoYKa9lpg3Fw3uVhjMMNiBLr6s2Bz+ZXJZM2FZaUHkU76o7cwPA/tcrMUbAPA77nrH8aW9r76kRGZGPRfWWn4GH5X67CjU6G+VnnjdP+25B90DxmikW5ec0tLoD/3WBwAsXmOfC0V+GEa6/8yyqjXTAX2XbudWavoukcuaaVhWmIiPqJHzaD5P/J5/2lNsmbw+ue21IZetdElqMfKDHZtys+heDmcYPREArAb0LCI/AwBOWSmghQIrTx8cRgEALL/sbcabKQDbCX8PC1wy1+++80f+pvqUO39kSA0rgF9W9VcS8/auvh+KSgwQGlRqpL3JLeeoN9q0UwGa37pfX3prAEWiWwB/rYbe5bVN8NbQdwAloP8CBnexhoGjgweAc4zf2RPniS/4mWHesFgwW4ysGBVo0CD8HVae3wzuHv2G1HsHTzN+X+mJv1UDc/ypJ8fTD8be29U1g0ICcqgvugD5kcDyik1hz/19eMV8tLLkFVzkBlab93ygjrofnC7+YemrCvCZQRAMrBY9C41Rrf8S9vbEZ0cMq8eW/vvbeMve653+tUqgFIzeaGCNqc9MwNeJ88URBEedwHuerIH1ZvHOCeDN84mcQWHPY30qNYU99iEnrltZGNunZ4ExqvVf0t6q3GfvUzv9qDSgVJi0Pnpsd3KDekur0BuJdFBYTx9M9QoA4BPv3pSW0bsEYIhC/yY2ElHq2lf98apBVEAF40IxRAyJhWjfU/Fzm0pKIxExABbX6D8f+474ULSv6EW91ut6iF6QL50cEahNJlPIbETRskqNSDbkUUH4FPgp3ukigGXqdcA9gJ8oUdBIlGVmrSAazBY3eHe0j4ASsQX2Qe/+NRSmqSR+jkyihq0Bd5mseylWCRi2PJUDCzf6bR/FXius2gwldMPPDasVA5YMQKBPD1ujSo1gczZ3oYHC5izzU7444iFQLP36O9/xqIq/4PCECh4I9rUK48K3xkhp1KE+RgB/tvT3jB/7UTj01MNKk3buHD2FMW5+IMEXi79eIIeGZuCI+7CzkMoNAXe+0DMQbF65Pp7oAgNVY/vsHMvnUFHuc+gnH/ZLfmH7+HyGZpoMPiqtz1U5NViIwZ+KB6G/VTEgbiyIG7+jQDwEnAFOWMKnprUFgBUUNVIRSgyCexNF9cJe4qVvetMCNDhHo7lRAkADbM1issIqSpv4Da3DAwB4SvQKEZpq8hMDFXoCXrqrUqMyy9h4gzIC0QBWLAEMqTcBKxm0CqgaO01GI1EIoNTYFwEDohsB+55CifKtnVZFiaJM+ONa79bwyIqRrq+DntYHHleh5ad85CsfrDb6UG6QgMH50q1SIzQbbVAEuoANWizeiNP3YhecTMAeRNBRYpq2tc3TtqZF6HoQLHYHnkKEvrZ4s2r61KaRLq7setD4z/A8AbvO2icWr8WbfMoKKggSbqhcn4QiGtvnTWU2Sej61GJV7rP47Gq3b+28dcd4fM7ah8ngIySJVEdTpSCTaBMDTAWwqVv1ibzqAr1gH/U466RlBJQAiBrR2pgsxpvp2ejoBADw7OulBu0KoqRsxeiUEjrISlMUduNdwb1BKF8fHRPlt4cgBSwEK0Aq9D+BpZWaYFh3oqfNgNXbuMzNTnTJE8ddJ2BI9CA4yzhdqNnGB41EUWTh0/bG3IACCsT8KmBgoYZP1YDMzDmFAAbnw++4M4Bh0GsBDz4tbiypH9o0MCgnrkKl9Ss1ukYJOiqBu2qJk0FcuAUechZLERwE4CKhqlpj7BpzhWVcgQ8Voa8t27r24gDtHr2REhcpOID4yzWxlHjIaXDhZSDbbWa94Ida6FpKKjW6LEEnSmBubJ/OGJffvAyV+yw7cO01gQoKk9ZHMY8xc2OupClQJU52+GUUABTFI+7cyNYQWACAayRAbjGchZ4oPioK5VVnXVW5mVwgWPvDHJLKDHB9MILvPTpaClijvij6JwlvHmquJixeDldd1kI7xlXubx8FytwKNosaATVLI7eIJ12nr70pCIgC0Svgbxtz3mKvvbu9WwC8VRNzsQgXIDXTswRQEHkCeNYN8kq7d6/9wVuB2fosjecth996Z4yc7gmA4iA2Npu7WkWU8vZKzYH3PTiIqYFSb1BQu3ZtLF7EuzygD/hm4YtvNpaA/QFfEBTXU3EzaUE2yjlyQXT+Dj4vgIcFefFG+lHXZhjaoLYzG7VTcb0pbuoLMsHx4hL1nhSb3+UBFC9t9CJ0lNELBtQU3jAGVWq8YRnE1EBFb8qKPjLfteDHVxDz0K5du/xCcQXZ6M+/8F3ufRYAXejDqeJq8qdJBjQ0IZYRJBSQNBKsv1KwmT4p9YkU8E+Mf1zy5uUtBHEWZ+H1Aha9gawRgAWjcmjlvFALqWXRbA6qrui8xd/oaUIveIeKPYSO47KGoi5WM1PN1J8kjfuc+4IXfYX6EHAGKghXWk8+iMWiZlUUqQCoaSrxJ/gbvF8Ev6+mf1AF3+e3ipM2BdTOBgDQiJQYXm1kM/2+3y4YEt0AeO4BIcq3JBL14hubKObRSo1wI1kgoRPL0aKov+Q2utKkH1r6EAC4d3BP4K+qrVtWo9A5CZ2lVOg6hJovAPijJX9E0BWI9kiTtOzc/Peb7h3dAwD8z5Lwx6ljE7soWAFum3nO9Z9MrtQ857obyTO3LSeeb0UfBNazfIPFVcnG5kbd4V/SPS7gV3+4loKRcE1bIgh9bwAza7Jgt4JN9YAHIk4Vw+JH1BKKSrel2LIVE9UMICM6RpX0DFKAAG1J8gNWcQsqvCWwrXITLPoeeoxzq7rRMNgdGE5XyARpsFD4YEB5hWiqydaoYTIAGhHosehXvviHVV9v7XwpfsPNOETEooyytNoGCPKnqbiqDwv+Gz/UpeDMy/Wlt0ZuHoGAue9Zo4IWwbDbULE+2ozlshFzzUBt3Oir2zlzHz4A3BcMBseV1hhBqjRiBxqUnSMiF4mSEsuMr1eXCJ6LvqjitlI0vXOaiKi81yZ/rB3f9vGpw1N9hTPRmfuAH0zrRsRihrlLW/wnrvB9NGM4gxssZ7hnRwCazVQmyK589HBwLzAknqNoXz2tCaDs44YGgixIQ0+4DinJDNdJlMWArUXlK4akkUAOeZancmo+2AsNg+EIIzBN4CUqN28R+gar18qrtAvNuJ2pFGQEVg0KZtixYweQmSzeljQgSqNohsdbv/XO6bfduXlcFezataupDRUwW75mfMofQRdgQbAPxbMPxl94ijJvEdPgEXuIyzaBwDqBPRWbPId30aPOCxYTnphxM06XPNQEZJAuTGmqY8PnNHxWhShXuO1PV8Cb9TKa7WZ7pEl5r6l2ZPQEwENSGOkzj8U7OZxr7CTP/t3KzfejR5wX2dHnQR/rxwL7OmfvVl7cnQhUE9CbkLG2KuTPQ8+gqak2RNMRoT0EkQJJIwEkyOJMEfmGMjzgRR669tpb2lHOUuqWq67yVPuWqzZfdVdANYcNXw2lzkVrJsRImFTa4Q4q+RB4ReuUmAI1qJagq7TDzXM+0ikNsh3NZhPWfqgim8UZRDZCUzKDLKI4xxtkqe9qB8JtdIAgW0NZGr2V2rRzfMqdcUqpH/2mO+PEq5QT6rLhVuCeDJegoTWQ8GsF+/juriV7M11E09ZApoq57iU1sOO4LhMksGLIoHH1AemSFqLeVgOf6kbp/8h4PesBPqc9tZcKNGWzL3pAL9EvBMRZ2edhrGd41i1e4ua7ckCVbrnKI67a/JrNd73iZq+0+eY7bp5uFpj8gk75pVZQFTRcIFoB065NrebU990URNO6AcReC9DmE4EnqOyj+8LMFVJFvHoT5zYWzqKPyFk96I6bBQWpqR3NKd9qT++cbk7vnp2Zbm9q+1UzQaYUUCBpICoWAaggadgakMUZqqFHeBNsUFJzyUzM+tR0ofQmGYDoIx/1svPkSvZRtAvxMFojlhgrqAFRE2THOJcuwJvLG1Sz4zyXLqGW364xm+TEPIYlDmuchpliWrA+4KMrneD5y4kfnBmsKiFP/WfPWHvz3/Hil6hCc+b7d3WCgg6268bGdnP6+p1B66apHZumgkaLmK1xDdUaX3vBfxUdLzW/FVhJpR8CJR5zH3gT0CVdAZmoV6hBd7z4lQpd5YEc8JAS13qBGHnkWXd5xAu7Ha66o7EpAFM7pnbMbJ/R4JqNzZnAagbUzM7mXTfNKCuetTWgkSg0j+hDN3gDBAg0/+KfuX0plZwjT5qlGWehf4xzJy2c1Us9NWafZV/cdO3RXrUYd9NVp2rwQt3jhsWYTXxrEJw77fWPE/zgfC6yKjt3VU0fFIagJi0f1VfqLf3ngPCDZpDSjU2tTbc3FYiJGzVUNJGuAue0hgpCgV0C5QoSukyoUK61XPRfSatEKyVJCA2Vs0xXSoJedwmsZlIcOhkp8rXASYFa4+ujCwiViACkdIc34BWq4r/ckQuubbevvXGHUrfkmO7a7FHdxFWb7dpP8ldr6podzUDkQZ+LPFrBVGqB79qhwnUEErpcBaqFLtkxo4hMi3FHoVhbY6amAtWAt86wnuBDUMvSCf2v2hGoFgiFhoK7ZlJdlqtQrqX8pyRUilZpTKhQJhiqEAoz9GdL+H//r2INFVvoeTcU+I9JegisFXjQa7r4w2ip0lzBHG0CYQai6V6aJjZdk3zRTKFZGrJUkim0hdhAIBBIn0hLXUIoUVogAjFywht08x3egDv+i0fc7IPhnpavD9RUoGqGlc9T2qxjRT4U2CvQbJ1Xv1pkVJGTZ2D9wUdgeQAxgbclDBZpI1Dj9QI7NZYrTIgtl1AuJCHyr3SrpKjUUK6gTEgoNFQQXq1oWIRQWELhGHYND5fdRNU74v9/FM7mOYPYRh0kOQZdEOiMQNgCTQJJAqGBxhwPAglpIumSpGkp0CyZKmRqyPIgS0MLwaAmkDaBogLTcxuKJgOGwH6Bp312LfIcWwgzWKe5ujQ72S0QB9YnfBBYxhXOUTrwbLo++9ec+SuCwBHobIFmBJItEBLsijzIEczWkK5omibpYgu0S6Y3zUwtWQoyNbasSSzVxXYFf3jMqQKr2OB5/Cv/86/8TxYV",
  "ember": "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",
});
