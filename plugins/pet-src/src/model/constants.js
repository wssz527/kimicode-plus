export const PLUGIN_ID = "kimicode-plus.pet";
export const COMMAND_OPEN = "kimicode-plus.pet.open";
export const COMMAND_TOGGLE = "kimicode-plus.pet.toggle";
export const COCKPIT_COMMAND_OPEN = "kimicode-plus.cockpit.open";

export const BLOB_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const BLOB_MAX_PLUGIN_BYTES = 32 * 1024 * 1024;
export const BLOB_MAX_COUNT = 256;
export const BLOB_IMPORT_ZIP_MAX_BYTES = 16 * 1024 * 1024;
export const BLOB_IMPORT_ZIP_MAX_FILES = 64;

export const IMPORT_BUDGET = Object.freeze({
  maxFileBytes: BLOB_MAX_FILE_BYTES,
  maxPluginBytes: BLOB_MAX_PLUGIN_BYTES,
  maxCount: BLOB_MAX_COUNT,
  maxZipBytes: BLOB_IMPORT_ZIP_MAX_BYTES,
  maxZipFiles: BLOB_IMPORT_ZIP_MAX_FILES,
});

export const MAX_SHEET_DIMENSION = 4096;
export const MAX_SHEET_PIXELS = 16_777_216;
export const MAX_DECODED_TOTAL_PIXELS = 24_000_000;
export const DECODED_SHEET_CACHE_LIMIT = 2;
export const MAX_DECODE_CONCURRENCY = 2;

export const THUMB_CACHE_LIMIT = 24;
export const THUMB_MAX_SIZE = 96;
export const MAX_THUMB_TOTAL_PIXELS = THUMB_CACHE_LIMIT * THUMB_MAX_SIZE * THUMB_MAX_SIZE;
export const MAX_THUMB_CONCURRENCY = 2;

export const DECODE_BUDGET = Object.freeze({
  maxSheetDimension: MAX_SHEET_DIMENSION,
  maxSheetPixels: MAX_SHEET_PIXELS,
  maxDecodedTotalPixels: MAX_DECODED_TOTAL_PIXELS,
  decodedSheetCacheLimit: DECODED_SHEET_CACHE_LIMIT,
  maxDecodeConcurrency: MAX_DECODE_CONCURRENCY,
  thumbCacheLimit: THUMB_CACHE_LIMIT,
  thumbMaxSize: THUMB_MAX_SIZE,
  maxThumbTotalPixels: MAX_THUMB_TOTAL_PIXELS,
  maxThumbConcurrency: MAX_THUMB_CONCURRENCY,
});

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

export const CODEX_STANDARD_COLS = 8;
export const CODEX_TILE_RATIO_MIN = 0.8;
export const CODEX_TILE_RATIO_MAX = 1.25;

export const ACTION_LABELS = Object.freeze({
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

export const ACTION_ALIASES = Object.freeze({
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

export const ACTION_ROW_HINTS = Object.freeze({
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

export const DEFAULT_SETTINGS = Object.freeze({
  visible: true,
  size: "md",
  dockToEdge: true,
  linkSessions: true,
  patrolEnabled: true,
});

export const STORAGE_KEYS = Object.freeze({
  visible: "visible",
  size: "size",
  dockToEdge: "dockToEdge",
  linkSessions: "linkSessions",
  patrolEnabled: "patrolEnabled",
  position: "pet.position",
  activeSource: "pet.activeSource",
  sheetConfigs: "pet.sheetConfigs",
  motionMode: "pet.motionMode",
  onboardingDismissed: "pet.onboardingDismissed",
});

export const IMAGE_EXT_TO_MIME = Object.freeze({
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
});

export const ALLOWED_IMAGE_MIMES = new Set(Object.values(IMAGE_EXT_TO_MIME));

export const SMILE_ICON_PATH = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2M9 9.5h.01M15 9.5h.01";
export const UPLOAD_ICON_PATH = "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12";
export const EYE_ICON_PATH = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z";
export const EYE_OFF_ICON_PATH = "M17.94 17.94A10.94 10.94 0 0 1 12 19C5.6 19 2 12 2 12a21.8 21.8 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 5c6.4 0 10 7 10 7a21.8 21.8 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22";
export const TRASH_ICON_PATH = "M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14Z";
export const REFRESH_ICON_PATH = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
export const SPARKLE_ICON_PATH = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Zm7 12 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z";
export const ACTIVITY_ICON_PATH = "M22 12h-4l-3 9L9 3l-3 9H2";
export const CLOSE_ICON_PATH = "M18 6 6 18M6 6l12 12";
export const HELP_ICON_PATH = "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 14h.01M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4";

export const VIEW_CACHE_TTL_MS = 15000;
export const MAX_VIEW_CANDIDATES = 6;
export const EDGE_MARGIN = 12;

export const POLL_BASE_MS = 12000;
export const POLL_MAX_MS = 60000;

export const ACTIVE_SESSION_STATES = new Set([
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

export const SESSION_PHASES = new Set(["running", "awaiting_approval", "background", "error", "idle"]);

export const ERROR_SESSION_STATES = new Set([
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

export const WAITING_APPROVAL_STATES = new Set([
  "waiting_approval",
  "awaiting_approval",
  "approval_pending",
  "pending_approval",
  "waiting_interaction",
  "needs_approval",
]);

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function clampInt(value, min, max, fallback) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(Math.round(n), min, max);
}

export function firstNonEmptyString(...values) {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

export function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function fileExtension(name) {
  const clean = String(name || "").trim().toLowerCase();
  const idx = clean.lastIndexOf(".");
  return idx >= 0 ? clean.slice(idx) : "";
}

export function baseName(name) {
  const clean = String(name || "").trim();
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

export function dirName(name) {
  const clean = String(name || "").trim();
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(0, idx) : "";
}

export function sanitizeBlobFileName(rawName, prefix = "pet-sheet/") {
  const base = baseName(String(rawName || "").replace(/\\/g, "/"))
    .replace(/[\x00-\x1f\x7f]/g, "")
    .replace(/\.\.+/g, ".")
    .trim();
  const safeBase = base && base !== "." && base !== ".." ? base : `sprite-${Date.now()}.png`;
  const combined = `${prefix}${safeBase}`;
  return combined.length <= 180 ? combined : combined.slice(0, 180);
}

export function isImageBlob(meta) {
  if (!meta || typeof meta !== "object") return false;
  const ct = String(meta.contentType || "").toLowerCase().split(";")[0].trim();
  if (ALLOWED_IMAGE_MIMES.has(ct)) return true;
  return Boolean(IMAGE_EXT_TO_MIME[fileExtension(meta.name)]);
}

export function isMetaJsonBlob(meta) {
  if (!meta || typeof meta !== "object") return false;
  const name = baseName(meta.name).toLowerCase();
  const ct = String(meta.contentType || "").toLowerCase().split(";")[0].trim();
  return name.endsWith(".json") || ct === "application/json";
}

export function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

export function base64ToBytes(base64) {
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
