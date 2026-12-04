export const PLUGIN_ID = "kimicode-plus.notifier";
export const COMMAND_OPEN = "kimicode-plus.notifier.open";
export const COMMAND_TEST = "kimicode-plus.notifier.test";

export const BELL_ICON_PATH =
  "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0";

const STORAGE_CONFIG_KEY = "notifier.config";
const STORAGE_AUDIT_KEY = "notifier.auditLog";

export const AUDIT_LIMIT = 30;
export const MAX_BLOB_FILE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_BLOB_QUOTA_BYTES = 32 * 1024 * 1024;
const SEEN_EVENT_LIMIT = 1000;
const EVENT_REPLAY_GRACE_MS = 5000;
const STATUS_POLL_MS = 15000;
const AUDIO_CLEANUP_SAFETY_MS = 120000;
const AUDIO_PLAY_START_TIMEOUT_MS = 2500;
const BLOB_NAME_PREFIX = "sounds/";

export const CHANNEL_TYPES = Object.freeze([
  {
    id: "feishu",
    label: "飞书",
    shortLabel: "飞书",
    placeholder: "https://open.feishu.cn/open-apis/bot/v2/hook/...",
    hint: "飞书 / Lark 自定义机器人 HTTPS Webhook，可选签名校验（HMAC-SHA256）。",
  },
  {
    id: "dingtalk",
    label: "钉钉",
    shortLabel: "钉钉",
    placeholder: "https://oapi.dingtalk.com/robot/send?access_token=...",
    hint: "钉钉自定义机器人 HTTPS Webhook，发送 Markdown 消息并支持可选加签。",
  },
  {
    id: "telegram",
    label: "Telegram",
    shortLabel: "Telegram",
    placeholder: "123456789:AAH...",
    hint: "通过官方 api.telegram.org 发送 Bot 消息，需填写 Bot Token 与目标 Chat ID。",
  },
  {
    id: "bark",
    label: "Bark (iOS)",
    shortLabel: "Bark",
    placeholder: "https://api.day.app/<device_key>",
    hint: "向 Bark HTTPS 端点发送 JSON 推送，可选分组、铃声与通知级别。",
  },
  {
    id: "custom",
    label: "通用 Webhook",
    shortLabel: "HTTPS",
    placeholder: "https://hooks.example.com/kimicode-plus",
    hint: "POST 标准化 JSON 载荷（source / event / title / summary / sessionId / timestamp）。",
  },
]);

export const EVENT_TYPES = Object.freeze([
  {
    id: "approval_needed",
    label: "需要人工审批",
    desc: "会话工具调用或操作等待人工批准时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "orange",
  },
  {
    id: "turn_completed",
    label: "长任务回合完成",
    desc: "主回合完成且耗时达到最小阈值时触发",
    urgent: false,
    defaultSound: "builtin:chime",
    feishuTemplate: "green",
  },
  {
    id: "turn_error",
    label: "回合异常中断",
    desc: "回合报错或执行失败中断时触发",
    urgent: true,
    defaultSound: "builtin:alert-double",
    feishuTemplate: "red",
  },
  {
    id: "quota_recovered",
    label: "额度恢复 / 续跑",
    desc: "429 额度恢复或自动续跑触发时触发",
    urgent: false,
    defaultSound: "builtin:soft-chord",
    feishuTemplate: "blue",
  },
]);

export const BUILTIN_SOUNDS = Object.freeze([
  {
    id: "none",
    label: "静音",
    desc: "不播放提示音",
  },
  {
    id: "builtin:chime",
    label: "清铃（chime）",
    desc: "清脆双音铃声，适合任务完成提醒",
  },
  {
    id: "builtin:soft-chord",
    label: "柔和和弦（soft-chord）",
    desc: "轻柔大七和弦，适合额度恢复与长任务完成",
  },
  {
    id: "builtin:alert-double",
    label: "双音警示（alert-double）",
    desc: "清晰双脉冲提示音，适合审批等待与报错中断",
  },
]);

export const BARK_LEVELS = Object.freeze([
  { value: "", label: "默认" },
  { value: "active", label: "默认响铃（active）" },
  { value: "timeSensitive", label: "时效性通知（timeSensitive）" },
  { value: "passive", label: "静默归档（passive）" },
  { value: "critical", label: "重要警告（critical）" },
]);

const EVENT_TYPE_MAP = Object.freeze(
  Object.fromEntries(EVENT_TYPES.map(item => [item.id, item])),
);

const CHANNEL_TYPE_MAP = Object.freeze(
  Object.fromEntries(CHANNEL_TYPES.map(item => [item.id, item])),
);

const BUILTIN_SOUND_MAP = Object.freeze(
  Object.fromEntries(BUILTIN_SOUNDS.map(item => [item.id, item])),
);

const ALLOWED_AUDIO_MIMES = Object.freeze({
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/ogg": "audio/ogg",
  "application/ogg": "audio/ogg",
  "audio/webm": "audio/webm",
  "audio/mp4": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
});

const EXT_TO_AUDIO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
});

const ICONS = Object.freeze({
  bell: [
    "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9",
    "M13.73 21a2 2 0 0 1-3.46 0",
  ],
  plus: ["M12 5v14", "M5 12h14"],
  send: ["M22 2 11 13", "M22 2 15 22 11 13 2 9 22 2"],
  play: ["M6 4l14 8-14 8V4Z"],
  trash: [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  ],
  edit: [
    "M12 20h9",
    "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z",
  ],
  upload: [
    "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4",
    "M17 8l-5-5-5 5",
    "M12 3v12",
  ],
  volume: [
    "M11 5 6 9H2v6h4l5 4V5Z",
    "M15.54 8.46a5 5 0 0 1 0 7.07",
    "M19.07 4.93a10 10 0 0 1 0 14.14",
  ],
  moon: ["M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"],
  check: ["M20 6 9 17l-5-5"],
  alert: [
    "M10.3 3.9 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  shield: ["M12 3l7 3v5c0 4.5-2.9 8.4-7 10-4.1-1.6-7-5.5-7-10V6l7-3Z"],
});

export function createDefaultConfig() {
  const events = {};
  for (const ev of EVENT_TYPES) {
    events[ev.id] = {
      webhook: true,
      sound: true,
      soundId: ev.defaultSound,
    };
  }
  return {
    version: 1,
    channels: [],
    events,
    filters: {
      minTurnDurationSec: 30,
      cooldownSec: 30,
      dndEnabled: false,
      dndStart: "23:00",
      dndEnd: "08:00",
      dndAllowUrgent: true,
    },
    audio: {
      masterVolume: 70,
    },
  };
}

function clampInt(raw, min, max, fallback) {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? "").trim());
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeHHMM(raw, fallback) {
  const s = typeof raw === "string" ? raw.trim() : "";
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return fallback;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function generateId(prefix = "ch") {
  try {
    if (globalThis.crypto?.randomUUID) {
      return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    }
  } catch {
    // fallback below
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeChannel(raw, vaultSummary = null) {
  const src = raw && typeof raw === "object" ? raw : {};
  const type = CHANNEL_TYPE_MAP[src.type] ? src.type : "custom";
  const allEventIds = EVENT_TYPES.map(e => e.id);
  const events = Array.isArray(src.events)
    ? src.events.filter(id => Boolean(EVENT_TYPE_MAP[id]))
    : allEventIds;
  const barkLevel = BARK_LEVELS.some(l => l.value === src.barkLevel) ? src.barkLevel : "";
  const summary = vaultSummary && typeof vaultSummary === "object" ? vaultSummary : null;
  const summaryForChannel = summary && String(summary.channelId || "") === String(src.id || "")
    ? summary
    : null;
  return {
    id: typeof src.id === "string" && src.id.trim() ? src.id.trim() : generateId("ch"),
    name: typeof src.name === "string" ? src.name.trim().slice(0, 60) : "",
    type,
    originalType: type,
    enabled: typeof src.enabled === "boolean" ? src.enabled : true,
    events: events.length > 0 ? [...new Set(events)] : allEventIds,
    url: "",
    secret: "",
    feishuMsgType: src.feishuMsgType === "text" ? "text" : "interactive",
    botToken: "",
    chatId: typeof src.chatId === "string" ? src.chatId.trim() : "",
    barkGroup: typeof src.barkGroup === "string" ? src.barkGroup.trim().slice(0, 60) : "",
    barkSound: typeof src.barkSound === "string" ? src.barkSound.trim().slice(0, 60) : "",
    barkLevel,
    host: typeof src.host === "string" ? src.host.trim() : (summaryForChannel?.host || ""),
    hasUrl: typeof src.hasUrl === "boolean"
      ? src.hasUrl
      : (summaryForChannel ? Boolean(summaryForChannel.hasUrl) : Boolean(src.url)),
    hasBotToken: typeof src.hasBotToken === "boolean"
      ? src.hasBotToken
      : (summaryForChannel ? Boolean(summaryForChannel.hasBotToken) : Boolean(src.botToken)),
    hasSecret: typeof src.hasSecret === "boolean"
      ? src.hasSecret
      : (summaryForChannel ? Boolean(summaryForChannel.hasSecret) : Boolean(src.secret)),
  };
}

const CHANNEL_CREDENTIAL_FIELDS = Object.freeze(["url", "botToken", "secret"]);

function clearChannelCredentialFields(draft) {
  for (const field of CHANNEL_CREDENTIAL_FIELDS) {
    delete draft[field];
  }
  draft.hasUrl = false;
  draft.hasBotToken = false;
  draft.hasSecret = false;
}

export function stripChannelSecrets(channel) {
  const ch = channel && typeof channel === "object" ? channel : {};
  const clean = { ...ch };
  delete clean.url;
  delete clean.secret;
  delete clean.botToken;
  if (typeof clean.hasUrl !== "boolean") clean.hasUrl = false;
  if (typeof clean.hasBotToken !== "boolean") clean.hasBotToken = false;
  if (typeof clean.hasSecret !== "boolean") clean.hasSecret = false;
  return clean;
}

export function normalizeConfig(raw) {
  const defaults = createDefaultConfig();
  const src = raw && typeof raw === "object" ? raw : {};
  const channels = Array.isArray(src.channels)
    ? src.channels.slice(0, 32).map(item => stripChannelSecrets(normalizeChannel(item)))
    : [];

  const events = {};
  const rawEvents = src.events && typeof src.events === "object" ? src.events : {};
  for (const ev of EVENT_TYPES) {
    const cur = rawEvents[ev.id] && typeof rawEvents[ev.id] === "object" ? rawEvents[ev.id] : {};
    const soundId = typeof cur.soundId === "string" && cur.soundId.trim()
      ? cur.soundId.trim()
      : ev.defaultSound;
    events[ev.id] = {
      webhook: typeof cur.webhook === "boolean" ? cur.webhook : defaults.events[ev.id].webhook,
      sound: typeof cur.sound === "boolean" ? cur.sound : defaults.events[ev.id].sound,
      soundId,
    };
  }

  const rawFilters = src.filters && typeof src.filters === "object" ? src.filters : {};
  const filters = {
    minTurnDurationSec: clampInt(rawFilters.minTurnDurationSec, 0, 3600, defaults.filters.minTurnDurationSec),
    cooldownSec: clampInt(rawFilters.cooldownSec, 0, 3600, defaults.filters.cooldownSec),
    dndEnabled: typeof rawFilters.dndEnabled === "boolean" ? rawFilters.dndEnabled : defaults.filters.dndEnabled,
    dndStart: normalizeHHMM(rawFilters.dndStart, defaults.filters.dndStart),
    dndEnd: normalizeHHMM(rawFilters.dndEnd, defaults.filters.dndEnd),
    dndAllowUrgent: typeof rawFilters.dndAllowUrgent === "boolean"
      ? rawFilters.dndAllowUrgent
      : defaults.filters.dndAllowUrgent,
  };

  const rawAudio = src.audio && typeof src.audio === "object" ? src.audio : {};
  const audio = {
    masterVolume: clampInt(rawAudio.masterVolume, 0, 100, defaults.audio.masterVolume),
  };

  return { version: 1, channels, events, filters, audio };
}

export function validateHttpsUrl(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "请填写 HTTPS Webhook 地址" };
  }
  if (trimmed.length > 2048) {
    return { ok: false, error: "Webhook 地址过长（不超过 2048 字符）" };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Webhook 地址格式无效，请填写完整 https:// 链接" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "安全限制：仅允许 https:// 协议端点" };
  }
  if (!parsed.hostname) {
    return { ok: false, error: "Webhook 地址缺少有效域名" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Webhook 地址不能在 URL 中内嵌用户名或密码" };
  }
  return { ok: true, url: parsed.toString(), parsed };
}

export function validateTelegramToken(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) {
    return { ok: false, error: "请填写 Telegram Bot Token" };
  }
  if (!/^\d+:[A-Za-z0-9_-]{10,256}$/.test(trimmed)) {
    return { ok: false, error: "Bot Token 格式无效（应为数字 ID 与密钥以冒号分隔）" };
  }
  return { ok: true, token: trimmed };
}

export function validateChannelDraft(draft) {
  if (Array.isArray(draft?.events) && draft.events.length === 0) {
    return { ok: false, error: "请至少勾选 1 类订阅事件" };
  }
  const ch = normalizeChannel(draft);
  if (!ch.name) {
    return { ok: false, error: "请填写渠道名称" };
  }
  const typeSwitched = Boolean(draft?.originalType)
    && draft.originalType !== ch.type;
  const existing = typeof draft === "object" && draft
    ? {
      hasUrl: typeSwitched ? false : Boolean(draft.hasUrl),
      hasBotToken: typeSwitched ? false : Boolean(draft.hasBotToken),
      hasSecret: typeSwitched ? false : Boolean(draft.hasSecret),
    }
    : { hasUrl: false, hasBotToken: false, hasSecret: false };
  const secretInput = {
    secret: typeof draft?.secret === "string" ? draft.secret.trim() : "",
  };
  if (ch.type === "telegram") {
    if (typeof draft?.botToken === "string" && draft.botToken.trim()) {
      const tokenRes = validateTelegramToken(draft.botToken.trim());
      if (!tokenRes.ok) return tokenRes;
    } else if (!existing.hasBotToken) {
      return { ok: false, error: "请填写 Telegram Bot Token（已保存的凭据可留空）" };
    }
    if (!ch.chatId) {
      return { ok: false, error: "请填写 Telegram Chat ID（数字 ID 或 @频道名）" };
    }
    if (/\s/.test(ch.chatId)) {
      return { ok: false, error: "Chat ID 不能包含空白字符" };
    }
    if (typeSwitched) {
      if (typeof draft?.botToken !== "string" || !draft.botToken.trim()) {
        return { ok: false, error: "渠道类型已切换，请重新填写 Telegram Bot Token" };
      }
      secretInput.clearSecret = true;
    }
    secretInput.botToken = typeof draft?.botToken === "string" ? draft.botToken.trim() : "";
    return { ok: true, channel: ch, secretInput };
  }
  if (typeof draft?.url === "string" && draft.url.trim()) {
    const urlRes = validateHttpsUrl(draft.url.trim());
    if (!urlRes.ok) return urlRes;
    if (ch.type === "bark") {
      const segs = urlRes.parsed.pathname.split("/").filter(Boolean);
      if (segs.length === 0) {
        return { ok: false, error: "Bark 地址需包含设备密钥路径，例如 https://api.day.app/<device_key>" };
      }
    }
    secretInput.url = draft.url.trim();
    if (typeSwitched && !secretInput.secret) {
      secretInput.clearSecret = true;
    }
    return { ok: true, channel: ch, secretInput };
  }
  if (!existing.hasUrl) {
    return { ok: false, error: "请填写 HTTPS Webhook 地址（已保存的凭据可留空）" };
  }
  if (typeSwitched) {
    return { ok: false, error: "渠道类型已切换，请重新填写新类型的 HTTPS Webhook 地址" };
  }
  return { ok: true, channel: ch, secretInput };
}

function tailMask(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "****";
  if (s.length <= 4) return "****";
  return `…${s.slice(-4)}`;
}

export function describeChannelTarget(channel) {
  if (!channel || typeof channel !== "object") return "--";
  const type = channel.type;
  if (type === "telegram") {
    return channel.hasBotToken
      ? `api.telegram.org${channel.chatId ? ` · Chat ${tailMask(channel.chatId)}` : ""}`
      : "Telegram 凭据未保存";
  }
  if (channel.host) {
    return channel.hasUrl ? `${channel.host}${channel.hasSecret ? " · 已加签" : ""}` : "凭据未保存";
  }
  return channel.hasUrl ? "已加密保存" : "凭据未保存";
}

export function sanitizeErrorText(err, redactFn) {
  const text = stripHtmlTags(err?.message ?? err ?? "未知错误");
  return truncateText(redactFn ? redactFn(text) : text, 180);
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, Math.min(i + chunkSize, arr.length));
    let bin = "";
    for (let j = 0; j < slice.length; j += 1) {
      bin += String.fromCharCode(slice[j]);
    }
    parts.push(bin);
  }
  return globalThis.btoa(parts.join(""));
}

export function base64ToBytes(base64) {
  const clean = String(base64 ?? "").replace(/\s+/g, "");
  if (!clean) return new Uint8Array(0);
  const bin = globalThis.atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function resolveAudioMime(fileName, rawType) {
  const normalizedRaw = typeof rawType === "string"
    ? rawType.split(";")[0].trim().toLowerCase()
    : "";
  if (normalizedRaw && ALLOWED_AUDIO_MIMES[normalizedRaw]) {
    return ALLOWED_AUDIO_MIMES[normalizedRaw];
  }
  const name = typeof fileName === "string" ? fileName.trim().toLowerCase() : "";
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = name.slice(dotIdx);
    if (EXT_TO_AUDIO_MIME[ext]) return EXT_TO_AUDIO_MIME[ext];
  }
  return "";
}

export function sanitizeBlobFileName(rawName) {
  const base = String(rawName ?? "sound.mp3")
    .replace(/[\\/\x00-\x1f\x7f]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  const safe = base || `sound_${Date.now()}.mp3`;
  const maxBaseLen = 180;
  return `${BLOB_NAME_PREFIX}${safe.slice(0, maxBaseLen)}`;
}

export function displayBlobName(name) {
  const s = typeof name === "string" ? name.trim() : "";
  return s.startsWith(BLOB_NAME_PREFIX) ? s.slice(BLOB_NAME_PREFIX.length) : s;
}

function formatIsoTimestamp(nowMs) {
  return new Date(nowMs).toISOString();
}

function parseMinutesOfDay(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

export function isWithinDndWindow(date, startHHMM, endHHMM) {
  const start = parseMinutesOfDay(startHHMM);
  const end = parseMinutesOfDay(endHHMM);
  if (start === null || end === null || start === end) return false;
  const d = date instanceof Date ? date : new Date(date);
  const cur = d.getHours() * 60 + d.getMinutes();
  if (start < end) {
    return cur >= start && cur < end;
  }
  return cur >= start || cur < end;
}

export function evaluateFilterDecision({
  eventKind,
  sessionId = "",
  durationSec = null,
  nowMs = Date.now(),
  config,
  cooldownMap,
}) {
  const evMeta = EVENT_TYPE_MAP[eventKind];
  const evRule = config?.events?.[eventKind];
  if (!evMeta || !evRule) {
    return { allowWebhook: false, allowSound: false, reason: "未知事件类型" };
  }
  if (!evRule.webhook && !evRule.sound) {
    return { allowWebhook: false, allowSound: false, reason: "事件已关闭" };
  }

  const filters = config.filters || {};
  if (eventKind === "turn_completed" && filters.minTurnDurationSec > 0) {
    if (typeof durationSec !== "number" || !Number.isFinite(durationSec) || durationSec < filters.minTurnDurationSec) {
      return {
        allowWebhook: false,
        allowSound: false,
        reason: `耗时 ${typeof durationSec === "number" ? `${Math.round(durationSec)}s` : "未知"} 低于最小阈值 ${filters.minTurnDurationSec}s`,
      };
    }
  }

  if (filters.dndEnabled && isWithinDndWindow(new Date(nowMs), filters.dndStart, filters.dndEnd)) {
    const urgentPass = Boolean(filters.dndAllowUrgent && evMeta.urgent);
    if (!urgentPass) {
      return {
        allowWebhook: false,
        allowSound: false,
        skippedByDnd: true,
        reason: `静默时段（${filters.dndStart}–${filters.dndEnd}）已跳过`,
      };
    }
  }

  const cooldownMs = Math.max(0, Number(filters.cooldownSec) || 0) * 1000;
  const cdKey = `${sessionId || "global"}::${eventKind}`;
  if (cooldownMs > 0 && cooldownMap instanceof Map) {
    const lastAt = cooldownMap.get(cdKey);
    if (typeof lastAt === "number" && nowMs - lastAt < cooldownMs) {
      return {
        allowWebhook: false,
        allowSound: false,
        reason: `冷却防抖中（${filters.cooldownSec}s 内已触发）`,
      };
    }
  }

  if (cooldownMap instanceof Map) {
    cooldownMap.set(cdKey, nowMs);
    if (cooldownMap.size > 240) {
      for (const [k, ts] of cooldownMap.entries()) {
        if (nowMs - ts > Math.max(cooldownMs, 600000)) {
          cooldownMap.delete(k);
        }
      }
    }
  }

  return {
    allowWebhook: Boolean(evRule.webhook),
    allowSound: Boolean(evRule.sound && evRule.soundId !== "none"),
    soundId: evRule.soundId,
    reason: "",
  };
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MiB`;
}

export function formatDateTime(ts) {
  const n = typeof ts === "number" ? ts : Date.parse(String(ts || ""));
  if (!Number.isFinite(n) || n <= 0) return "--";
  const d = new Date(n);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDurationSec(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n} 秒`;
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return rem > 0 ? `${m} 分 ${rem} 秒` : `${m} 分钟`;
}

function truncateText(text, maxLen = 140) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1)}…`;
}

function stripHtmlTags(text) {
  return String(text ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const SAFE_SESSION_TITLE_MAX = 24;

export function sanitizeSessionLabel(sessionId = "", sessionTitle = "") {
  const id = stripHtmlTags(String(sessionId || "")).replace(/[^\w.-]+/g, "_");
  const title = stripHtmlTags(String(sessionTitle || ""));
  if (title) {
    return truncateText(title, SAFE_SESSION_TITLE_MAX) + (id ? ` (${id.slice(0, 8)})` : "");
  }
  if (id) {
    return id.length > 12 ? `${id.slice(0, 12)}…` : id;
  }
  return "全局";
}

export function buildMinimalApprovalNotification({ sessionId = "", sessionTitle = "", pendingCount = 1, toolCategory = "" } = {}) {
  const count = Math.max(1, Math.round(Number(pendingCount) || 1));
  const category = stripHtmlTags(String(toolCategory || "")).trim();
  const safeCategory = /^[\w\u4e00-\u9fa5 ·-]{1,20}$/.test(category) ? category : "";
  return {
    event: "approval_pending",
    title: "等待人工审批",
    summary: safeCategory
      ? `会话有 ${count} 项待审批交互（${safeCategory}），请回到 Kimi Code 客户端确认。`
      : `会话有 ${count} 项待审批交互，请回到 Kimi Code 客户端确认。`,
    sessionLabel: sanitizeSessionLabel(sessionId, sessionTitle),
  };
}

function isQuotaErrorCode(code) {
  if (code === 429) return true;
  const s = String(code ?? "").trim().toLowerCase();
  return s === "429" || s.includes("429") || s.includes("rate_limit") || s.includes("quota");
}

// Dedup keys must be stable across plugin reloads and event-pump replays, so
// they are derived only from the event's own identity fields. The consume-time
// clock (Date.now()) is never mixed in: the pump rebuilds from cursor 0 after a
// reload, and a timestamp taken at consume time would make the same historical
// event look new again.
export function stableEventTimestampMs(raw, payload = null) {
  const sources = raw && typeof raw === "object" ? [raw, payload && typeof payload === "object" ? payload : null] : [];
  for (const src of sources) {
    if (!src) continue;
    for (const field of ["timestamp", "ts", "at", "endedAt", "ended_at", "detectedAt", "createdAt", "created_at"]) {
      const value = src[field];
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        return Math.round(value);
      }
      if (typeof value === "string" && value.trim()) {
        const parsed = Date.parse(value.trim());
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return 0;
}

export function buildTurnEventKey(sessionId, turnId, outcome, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const tid = String(turnId || "").trim();
  if (tid) return `turn:${sid}:${tid}:${outcome}`;
  const identity = String(streamIdentity || "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (identity) return `turn:${sid}:${outcome}:${identity}`;
  // No stable identity at all: return "" so the caller skips the permanent
  // dedupe ledger — a per-instance nonce keeps independent events distinct
  // instead of letting "unknown" swallow every later event.
  return "";
}

export function buildRequestErrorKey(sessionId, requestId, turnId, statusCode, errorCode, timestampMs, streamIdentity = "") {
  const sid = String(sessionId || "").trim();
  const identity = String(requestId || "").trim()
    || String(streamIdentity || "").trim()
    || String(turnId || "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  const code = String(statusCode ?? errorCode ?? "").trim() || "unknown";
  return `reqerr:${sid}:${identity}:${code}`;
}

export function buildRecoveryEventKey(eventId, bootScopedSeq, timestampMs, sessionId) {
  const identity = String(eventId ?? "").trim()
    || String(bootScopedSeq ?? "").trim()
    || String(timestampMs > 0 ? timestampMs : "");
  if (!identity) return "";
  return `recovery:${identity}:${String(sessionId || "").trim()}`;
}

// Durable event identity takes precedence over process-local bus sequence
// numbers so a host restart (which resets sequence numbers to 1) never collides
// with previously persisted dedupe records. Sequence numbers are only used for
// persistent dedupe when qualified with the core's per-boot epoch (`_bootId`).
export function eventStreamIdentityOf(raw) {
  if (!raw || typeof raw !== "object") return "";
  for (const field of ["eventId", "event_id", "requestId", "request_id", "id"]) {
    const value = raw[field];
    if (value === undefined || value === null) continue;
    const text = typeof value === "number"
      ? (Number.isFinite(value) ? String(value) : "")
      : String(value).trim();
    if (text) return text;
  }
  const bootId = String(raw._bootId ?? raw.bootId ?? "").trim();
  const seqVal = raw._seq ?? raw.seq;
  if (bootId && seqVal !== undefined && seqVal !== null) {
    const seqText = typeof seqVal === "number"
      ? (Number.isFinite(seqVal) ? String(seqVal) : "")
      : String(seqVal).trim();
    if (seqText) return `${bootId}:${seqText}`;
  }
  return "";
}

function el(doc, tag, attrs = null, children = []) {
  const node = doc.createElement(tag);
  let deferredSelectValue;
  if (attrs && typeof attrs === "object") {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || val === false) continue;
      if (key === "class") {
        node.className = String(val);
      } else if (key === "text") {
        node.textContent = String(val);
      } else if (key === "value" && tag === "select") {
        deferredSelectValue = String(val);
      } else if (key === "value" && (tag === "input" || tag === "textarea")) {
        node.value = String(val);
      } else if (key === "checked" && tag === "input") {
        node.checked = Boolean(val);
      } else if (key === "disabled") {
        node.disabled = Boolean(val);
      } else if (key === "hidden") {
        node.hidden = Boolean(val);
      } else if (key === "open" && tag === "details") {
        node.open = Boolean(val);
      } else if (key.startsWith("on") && typeof val === "function") {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else {
        node.setAttribute(key, val === true ? "" : String(val));
      }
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
  if (deferredSelectValue !== undefined) {
    node.value = deferredSelectValue;
  }
  return node;
}

function createSvg(doc, paths, size = 14) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = doc.createElementNS(ns, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const p = doc.createElementNS(ns, "path");
    p.setAttribute("d", d);
    svg.append(p);
  }
  return svg;
}

function detectColorScheme(ctx, doc) {
  try {
    const scheme = ctx?.ui?.theme?.()?.scheme;
    if (scheme === "dark" || scheme === "light") return scheme;
  } catch {
    // ignore theme query error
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

function getActiveSessionId(ctx) {
  try {
    const id = typeof ctx?.activeSessionId === "function"
      ? ctx.activeSessionId()
      : (typeof ctx?.sessions?.activeId === "function" ? ctx.sessions.activeId() : "");
    return typeof id === "string" ? id.trim() : "";
  } catch {
    return "";
  }
}

async function readFileAsBytes(file) {
  if (typeof file?.arrayBuffer === "function") {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error("读取本地音频文件失败"));
      reader.readAsArrayBuffer(file);
    });
  }
  throw new Error("当前环境无法读取本地文件");
}

function createAudioPlayer(ctx) {
  let audioCtx = null;
  let disposed = false;
  const activeAudios = new Set();

  async function playBuiltin(soundId, volume) {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") throw new Error("当前运行环境不支持 Web Audio API");
    if (!audioCtx || audioCtx.state === "closed") audioCtx = new Ctor();
    const liveAc = audioCtx;
    if (liveAc.state === "suspended") await liveAc.resume();
    if (disposed) return { played: false, label: "已停用" };

    const label = BUILTIN_SOUND_MAP[soundId]?.label || BUILTIN_SOUND_MAP["builtin:chime"].label;
    const master = liveAc.createGain();
    const peak = 0.34 * volume;
    master.gain.setValueAtTime(1, liveAc.currentTime);
    master.connect(liveAc.destination);

    const now = liveAc.currentTime;
    let playing = 0;
    const scheduleTone = ({ freq, start, duration, type = "sine", gainScale = 1, attack = 0.012 }) => {
      const osc = liveAc.createOscillator();
      const gain = liveAc.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      const level = Math.max(0.0001, peak * gainScale);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.linearRampToValueAtTime(level, now + start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      osc.connect(gain);
      gain.connect(master);
      playing += 1;
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
        playing -= 1;
        if (playing === 0) master.disconnect();
      };
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    };

    if (soundId === "builtin:soft-chord") {
      [349.23, 440.0, 523.25, 659.25].forEach((freq, idx) => {
        scheduleTone({ freq, start: idx * 0.055, duration: 0.72, gainScale: 0.52, attack: 0.03 });
      });
    } else if (soundId === "builtin:alert-double") {
      scheduleTone({ freq: 880.0, start: 0.0, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.11, duration: 0.16, gainScale: 0.9 });
      scheduleTone({ freq: 880.0, start: 0.32, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.43, duration: 0.22, gainScale: 0.95 });
    } else {
      scheduleTone({ freq: 1046.5, start: 0.0, duration: 0.34, gainScale: 0.85 });
      scheduleTone({ freq: 2093.0, start: 0.0, duration: 0.18, type: "triangle", gainScale: 0.22 });
      scheduleTone({ freq: 1318.51, start: 0.14, duration: 0.44, gainScale: 0.9 });
    }
    return { played: true, label };
  }

  function stopBlobAudios() {
    for (const cleanup of activeAudios) cleanup();
  }

  async function playBlob(blobId, volume, replaceExisting) {
    if (!ctx?.storage?.blobs?.get) throw new Error("未授予 storage:blob 能力，无法读取自定义音频");
    const data = await ctx.storage.blobs.get(blobId);
    if (disposed) return { played: false, label: "已停用" };
    if (typeof data?.dataBase64 !== "string") throw new Error("未找到对应的自定义音频文件");
    if (typeof Audio !== "function" || typeof URL.createObjectURL !== "function") {
      throw new Error("当前运行环境不支持 Blob 音频播放");
    }
    if (replaceExisting) stopBlobAudios();
    const blob = new Blob([base64ToBytes(data.dataBase64)], { type: data.contentType || "audio/mpeg" });
    const url = URL.createObjectURL(blob);
    let audio;
    let playbackTimer;
    let startTimer;
    let stopPlayback;
    const stopped = new Promise(resolve => { stopPlayback = resolve; });
    const cleanup = () => {
      if (!activeAudios.delete(cleanup)) return;
      clearTimeout(startTimer);
      clearTimeout(playbackTimer);
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
      URL.revokeObjectURL(url);
      stopPlayback(false);
    };
    activeAudios.add(cleanup);
    try {
      audio = new Audio(url);
      audio.volume = volume;
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      playbackTimer = setTimeout(cleanup, AUDIO_CLEANUP_SAFETY_MS);
      const startTimeout = new Promise((_, reject) => {
        startTimer = setTimeout(() => reject(new Error("音频播放启动超时")), AUDIO_PLAY_START_TIMEOUT_MS);
      });
      const played = await Promise.race([Promise.resolve(audio.play()).then(() => true), startTimeout, stopped]);
      return { played, label: displayBlobName(data.name) || blobId };
    } catch (err) {
      cleanup();
      throw err;
    } finally {
      clearTimeout(startTimer);
    }
  }

  function play(soundId, volumePct, { replaceExisting = false } = {}) {
    const volume = clampInt(volumePct, 0, 100, 70) / 100;
    if (disposed || !soundId || soundId === "none" || volume === 0) return { played: false, label: "静音" };
    return soundId.startsWith("blob:")
      ? playBlob(soundId.slice(5), volume, replaceExisting)
      : playBuiltin(soundId, volume);
  }

  function dispose() {
    disposed = true;
    stopBlobAudios();
    void audioCtx?.close().catch(() => {});
    audioCtx = null;
  }

  return { play, dispose };
}

const PANEL_CSS = `
:host {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  height: 100%;
  color-scheme: light;
  --nt-bg: var(--color-bg, #ffffff);
  --nt-surface: var(--color-surface, #ffffff);
  --nt-surface-2: var(--color-bg-secondary, #f5f5f5);
  --nt-text: var(--color-text, rgba(0, 0, 0, 0.9));
  --nt-muted: var(--color-text-muted, #626262);
  --nt-line: var(--color-line, rgba(0, 0, 0, 0.1));
  --nt-border: var(--color-border, rgba(0, 0, 0, 0.14));
  --nt-hover: var(--color-hover, rgba(0, 0, 0, 0.05));
  --nt-accent: var(--blue, var(--color-accent, #1783ff));
  --nt-ok: var(--color-success, #16a34a);
  --nt-warn: var(--color-warning, #d97706);
  --nt-danger: var(--color-danger, #dc2626);
  --nt-font: var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif);
  --nt-mono: var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  color: var(--nt-text);
  font: 13px/1.5 var(--nt-font);
}

:host([data-scheme="dark"]) {
  color-scheme: dark;
  --nt-bg: var(--color-bg, #121212);
  --nt-surface: var(--color-surface, #1f1f1f);
  --nt-surface-2: var(--color-bg-secondary, #1a1a1a);
  --nt-text: var(--color-text, rgba(255, 255, 255, 0.84));
  --nt-muted: var(--color-text-muted, #9a9a9a);
  --nt-line: var(--color-line, rgba(255, 255, 255, 0.12));
  --nt-border: var(--color-border, rgba(255, 255, 255, 0.16));
  --nt-hover: var(--color-hover, rgba(255, 255, 255, 0.06));
  --nt-accent: var(--blue, var(--color-accent, #1a88ff));
  --nt-ok: var(--color-success, #4ade80);
  --nt-warn: var(--color-warning, #fbbf24);
  --nt-danger: var(--color-danger, #f87171);
}

* { box-sizing: border-box; }

.nt-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  background: var(--nt-bg);
  -webkit-app-region: no-drag;
}

.nt-shell.is-settings {
  border: 1px solid var(--nt-line);
  border-radius: 8px;
  overflow: hidden;
}

button, input, select, summary {
  -webkit-app-region: no-drag;
  font-family: inherit;
}

button:focus-visible, input:focus-visible, select:focus-visible, summary:focus-visible {
  outline: 2px solid var(--nt-accent);
  outline-offset: 1px;
}

.nt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--nt-line);
  background: var(--nt-bg);
}

.nt-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.nt-head-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--nt-accent);
  flex-shrink: 0;
}

.nt-title-wrap {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.nt-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.nt-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
  white-space: nowrap;
}

.nt-sub {
  font-size: 11.5px;
  color: var(--nt-muted);
  font-variant-numeric: tabular-nums;
}

.nt-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  background: var(--nt-surface-2);
  color: var(--nt-muted);
  white-space: nowrap;
}

.nt-pill.is-ok {
  background: color-mix(in srgb, var(--nt-ok) 14%, transparent);
  color: var(--nt-ok);
}

.nt-pill.is-warn {
  background: color-mix(in srgb, var(--nt-warn) 15%, transparent);
  color: var(--nt-warn);
}

.nt-pill.is-danger {
  background: color-mix(in srgb, var(--nt-danger) 15%, transparent);
  color: var(--nt-danger);
}

.nt-pill.is-accent {
  background: color-mix(in srgb, var(--nt-accent) 14%, transparent);
  color: var(--nt-accent);
}

.nt-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 4px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--nt-line);
  background: var(--nt-bg);
}

.nt-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--nt-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 120ms ease, color 120ms ease;
}

.nt-tab:hover {
  background: var(--nt-hover);
  color: var(--nt-text);
}

.nt-tab[aria-selected="true"] {
  background: var(--nt-surface-2);
  border-color: var(--nt-line);
  color: var(--nt-text);
  font-weight: 600;
}

.nt-tab-count {
  font-size: 10.5px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--nt-hover);
  color: var(--nt-muted);
  font-variant-numeric: tabular-nums;
}

.nt-tab[aria-selected="true"] .nt-tab-count {
  background: color-mix(in srgb, var(--nt-accent) 14%, transparent);
  color: var(--nt-accent);
}

.nt-notice-wrap {
  padding: 8px 14px 0;
}

.nt-notice {
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid var(--nt-line);
  background: var(--nt-surface-2);
  font-size: 12px;
  color: var(--nt-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nt-notice.is-ok {
  border-color: color-mix(in srgb, var(--nt-ok) 36%, transparent);
  background: color-mix(in srgb, var(--nt-ok) 10%, transparent);
  color: var(--nt-ok);
}

.nt-notice.is-warn {
  border-color: color-mix(in srgb, var(--nt-warn) 40%, transparent);
  background: color-mix(in srgb, var(--nt-warn) 10%, transparent);
  color: var(--nt-warn);
}

.nt-notice.is-error {
  border-color: color-mix(in srgb, var(--nt-danger) 40%, transparent);
  background: color-mix(in srgb, var(--nt-danger) 10%, transparent);
  color: var(--nt-danger);
}

.nt-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px 18px;
}

.nt-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nt-pane[hidden] {
  display: none;
}

.nt-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nt-sec-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--nt-text);
}

.nt-sec-sub {
  font-size: 11.5px;
  color: var(--nt-muted);
  font-variant-numeric: tabular-nums;
}

.nt-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 11px;
  border-radius: 8px;
  border: 1px solid var(--nt-line);
  background: var(--nt-surface);
}

.nt-card.is-muted {
  opacity: 0.72;
}

.nt-card.is-editor {
  background: var(--nt-surface-2);
  border-color: var(--nt-border);
}

.nt-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nt-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
}

.nt-card-title {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nt-url-preview {
  font-family: var(--nt-mono);
  font-size: 11.5px;
  color: var(--nt-muted);
  background: var(--nt-surface-2);
  padding: 4px 7px;
  border-radius: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nt-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.nt-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  background: var(--nt-surface-2);
  border: 1px solid var(--nt-line);
  color: var(--nt-muted);
}

.nt-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.nt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--nt-border);
  border-radius: 6px;
  background: var(--nt-surface);
  color: var(--nt-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: background 120ms ease, border-color 120ms ease;
}

.nt-btn:hover:not(:disabled) {
  background: var(--nt-hover);
}

.nt-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.nt-btn.is-primary {
  border-color: var(--nt-accent);
  background: var(--nt-accent);
  color: #ffffff;
}

.nt-btn.is-primary:hover:not(:disabled) {
  background: var(--nt-accent);
  filter: brightness(0.95);
}

.nt-btn.is-danger {
  border-color: color-mix(in srgb, var(--nt-danger) 45%, transparent);
  color: var(--nt-danger);
}

.nt-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--nt-danger) 10%, transparent);
}

.nt-btn.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--nt-muted);
  padding: 0 7px;
}

.nt-btn.is-ghost:hover:not(:disabled) {
  background: var(--nt-hover);
  color: var(--nt-text);
}

.nt-btn.is-xs {
  height: 24px;
  padding: 0 8px;
  font-size: 11.5px;
}

.nt-tpl-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.nt-tpl-btn {
  height: 26px;
  padding: 0 9px;
  border-radius: 6px;
  border: 1px solid var(--nt-border);
  background: var(--nt-surface);
  color: var(--nt-muted);
  font-size: 12px;
  cursor: pointer;
}

.nt-tpl-btn[aria-pressed="true"] {
  border-color: var(--nt-accent);
  background: color-mix(in srgb, var(--nt-accent) 12%, transparent);
  color: var(--nt-accent);
  font-weight: 600;
}

.nt-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.nt-label {
  font-size: 11.5px;
  color: var(--nt-muted);
  font-weight: 500;
}

.nt-input, .nt-select {
  width: 100%;
  height: 30px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--nt-border);
  background: var(--nt-bg);
  color: var(--nt-text);
  font-size: 12.5px;
}

.nt-input.is-mono {
  font-family: var(--nt-mono);
  font-size: 12px;
}

.nt-grid2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.nt-hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--nt-muted);
  line-height: 1.45;
}

.nt-check-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--nt-text);
  cursor: pointer;
}

.nt-check-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.nt-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
}

.nt-switch input {
  accent-color: var(--nt-accent);
  margin: 0;
  cursor: pointer;
}

.nt-test-res {
  font-size: 11.5px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--nt-surface-2);
  border: 1px solid var(--nt-line);
  word-break: break-word;
  font-variant-numeric: tabular-nums;
}

.nt-test-res.is-ok {
  border-color: color-mix(in srgb, var(--nt-ok) 36%, transparent);
  background: color-mix(in srgb, var(--nt-ok) 9%, transparent);
  color: var(--nt-ok);
}

.nt-test-res.is-error {
  border-color: color-mix(in srgb, var(--nt-danger) 38%, transparent);
  background: color-mix(in srgb, var(--nt-danger) 9%, transparent);
  color: var(--nt-danger);
}

.nt-empty {
  padding: 16px 12px;
  border-radius: 8px;
  border: 1px dashed var(--nt-border);
  background: var(--nt-surface-2);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nt-empty strong {
  font-size: 13px;
}

.nt-empty p {
  margin: 0;
  font-size: 12px;
  color: var(--nt-muted);
}

.nt-event-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.nt-sound-pick {
  display: flex;
  align-items: center;
  gap: 6px;
}

.nt-sound-pick .nt-select {
  flex: 1 1 auto;
  height: 28px;
}

.nt-slider-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.nt-slider {
  flex: 1 1 auto;
  accent-color: var(--nt-accent);
  cursor: pointer;
}

.nt-slider-val {
  min-width: 40px;
  text-align: right;
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.nt-quota-bar {
  width: 100%;
  height: 6px;
  border-radius: 999px;
  background: var(--nt-surface-2);
  overflow: hidden;
  border: 1px solid var(--nt-line);
}

.nt-quota-fill {
  height: 100%;
  background: var(--nt-accent);
  border-radius: 999px;
  transition: width 160ms ease;
}

.nt-quota-fill.is-warn {
  background: var(--nt-warn);
}

.nt-quota-fill.is-danger {
  background: var(--nt-danger);
}

.nt-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 6px;
  background: var(--nt-surface-2);
  min-width: 0;
}

.nt-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.nt-row-title {
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nt-row-sub {
  font-size: 11px;
  color: var(--nt-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nt-audit-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 9px;
  border-radius: 6px;
  background: var(--nt-surface-2);
  border: 1px solid var(--nt-line);
  font-size: 11.5px;
}

.nt-audit-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.nt-audit-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.nt-audit-target {
  font-family: var(--nt-mono);
  font-size: 11px;
  color: var(--nt-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nt-audit-detail {
  color: var(--nt-muted);
  word-break: break-word;
}

.nt-code {
  margin: 0;
  padding: 8px;
  border-radius: 6px;
  background: var(--nt-bg);
  border: 1px solid var(--nt-line);
  font-family: var(--nt-mono);
  font-size: 11px;
  line-height: 1.45;
  overflow-x: auto;
  color: var(--nt-muted);
  white-space: pre;
}

.nt-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .nt-tab, .nt-btn, .nt-quota-fill { transition: none; }
}
`;

const LIVE_CONTROLLER_KEY = Symbol.for("kimicode-plus.notifier.liveController");

function getLiveController() {
  return globalThis[LIVE_CONTROLLER_KEY] || null;
}

function setLiveController(ctrl) {
  if (ctrl) {
    globalThis[LIVE_CONTROLLER_KEY] = ctrl;
  } else {
    delete globalThis[LIVE_CONTROLLER_KEY];
  }
}

function webhookDedupeKey(channelId, eventKey) {
  if (!eventKey) return "";
  const key = `${channelId}:${eventKey}`;
  const bytes = new TextEncoder().encode(key);
  if (bytes.length <= 256) return key;
  let hash = 14695981039346656037n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return `${channelId}:event:${hash.toString(16)}`;
}

function createNotifierController(ctx, { backgroundMonitoring = true } = {}) {
  let disposed = false;
  let noticeTimer = null;
  let statusTimer = null;
  let activeSessionSub = null;
  let activeSessionId = getActiveSessionId(ctx);
  let activePanelHandle = null;
  let entryHandle = null;
  const subscriptions = [];
  const registeredCommands = [];
  const surfaces = new Set();
  const audioPlayer = createAudioPlayer(ctx);
  const cooldownMap = new Map();
  const turnStartedAt = new Map();
  const seenEventKeys = new Set();
  const sessionTitleCache = new Map();
  const quotaBlockedSessions = new Map();
  const recentFallbackRecoveries = new Map();
  const activatedAtMs = Date.now();
  const redact = str => ctx?.redact?.text ? ctx.redact.text(str) : str;
  const errorText = err => sanitizeErrorText(err, redact);
  let lastDndActive = false;

  const state = {
    config: createDefaultConfig(),
    auditLog: [],
    blobs: {
      items: [],
      totalBytes: 0,
      quotaBytes: DEFAULT_BLOB_QUOTA_BYTES,
      supported: Boolean(ctx?.storage?.blobs),
      loading: false,
    },
    activeTab: "channels",
    editingChannelId: null,
    channelDraft: null,
    channelFormError: "",
    filterDraft: null,
    filterFormError: "",
    saving: false,
    uploadingBlob: false,
    testingAll: false,
    testResults: new Map(),
    notice: null,
    vaultUnlocked: false,
    vaultLoaded: false,
    versions: {
      header: 0,
      notice: 0,
      tabs: 0,
      channels: 0,
      rules: 0,
      sounds: 0,
      logs: 0,
    },
  };

  function bump(...keys) {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(state.versions, k)) {
        state.versions[k] += 1;
      }
    }
    notifySurfaces();
  }

  function notifySurfaces() {
    if (disposed) return;
    for (const surface of [...surfaces]) {
      try { surface.sync(); } catch {}
    }
  }

  function setNotice(tone, text, ttlMs = 4500) {
    if (disposed) return;
    state.notice = text ? { tone, text } : null;
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (state.notice && ttlMs > 0) {
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        if (!disposed) {
          state.notice = null;
          bump("notice");
        }
      }, ttlMs);
    }
    bump("notice");
  }

  async function coreRequest(action, params = {}) {
    if (!ctx?.core?.request || typeof ctx.core.request !== "function") {
      throw new Error("核心请求通道不可用");
    }
    return ctx.core.request(action, params);
  }

  async function refreshVaultStatus() {
    try {
      const status = await coreRequest("notify.channel.status", {});
      if (disposed) return;
      state.vaultUnlocked = Boolean(status?.unlocked);
      for (const channel of state.config.channels) {
        const summary = status?.channels?.[channel.id];
        if (!summary) continue;
        channel.hasUrl = Boolean(summary.hasUrl);
        channel.hasBotToken = Boolean(summary.hasBotToken);
        channel.hasSecret = Boolean(summary.hasSecret);
        if (summary.host) channel.host = summary.host;
        if (CHANNEL_TYPE_MAP[summary.type]) channel.type = summary.type;
      }
    } catch (err) {
      if (disposed) return;
      state.vaultUnlocked = false;
      ctx.log?.("warn", `读取凭据库渠道状态失败：${errorText(err)}`);
    }
    state.vaultLoaded = true;
    bump("channels", "header");
  }

  async function loadConfig() {
    if (!ctx?.storage?.get) return;
    let rawConfig;
    try {
      rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
    } catch (err) {
      ctx.log?.("warn", `读取通知配置失败：${errorText(err)}`);
    }
    if (disposed) return;
    state.config = normalizeConfig(rawConfig);
    state.filterDraft = { ...state.config.filters };
    bump("header", "tabs", "channels", "rules", "sounds");
  }

  async function persistConfig() {
    if (disposed || !ctx?.storage?.set) return;
    const channels = state.config.channels.map(stripChannelSecrets);
    await ctx.storage.set(STORAGE_CONFIG_KEY, { ...state.config, channels });
  }

  async function loadAuditLog() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_AUDIT_KEY);
      if (disposed) return;
      state.auditLog = Array.isArray(saved) ? saved.slice(0, AUDIT_LIMIT) : [];
    } catch {
      state.auditLog = [];
    }
    bump("tabs", "logs");
  }

  async function appendAudit(entry) {
    if (disposed) return;
    const item = {
      id: generateId("log"),
      at: entry.at || Date.now(),
      kind: entry.kind || "webhook",
      event: entry.event || "test",
      target: errorText(entry.target || "--"),
      status: entry.status || "ok",
      detail: errorText(entry.detail || ""),
    };
    state.auditLog = [item, ...state.auditLog].slice(0, AUDIT_LIMIT);
    bump("tabs", "logs");
    if (ctx?.storage?.set) {
      try {
        await ctx.storage.set(STORAGE_AUDIT_KEY, state.auditLog);
      } catch {
        // ignore storage write error for audit
      }
    }
  }

  async function clearAuditLog() {
    state.auditLog = [];
    bump("tabs", "logs");
    if (ctx?.storage?.set) {
      try {
        await ctx.storage.set(STORAGE_AUDIT_KEY, []);
      } catch {
        // ignore
      }
    }
    setNotice("ok", "已清空推送与播音审计日志。");
  }

  async function refreshBlobs() {
    if (!ctx?.storage?.blobs?.list) {
      state.blobs.supported = false;
      bump("sounds", "rules");
      return;
    }
    state.blobs.supported = true;
    state.blobs.loading = true;
    bump("sounds");
    try {
      const res = await ctx.storage.blobs.list();
      if (disposed) return;
      const items = Array.isArray(res?.items) ? res.items : [];
      state.blobs.items = items;
      state.blobs.totalBytes = Number(res?.totalBytes) || 0;
      state.blobs.quotaBytes = Number(res?.quotaBytes) || DEFAULT_BLOB_QUOTA_BYTES;
    } catch (err) {
      if (!disposed) {
        setNotice("error", `读取自定义音频库失败：${errorText(err)}`);
      }
    } finally {
      state.blobs.loading = false;
      if (!disposed) bump("tabs", "sounds", "rules");
    }
  }

  async function uploadAudioFile(file) {
    if (disposed || !file) return;
    if (!ctx?.storage?.blobs?.put) {
      setNotice("error", "当前未授予独立 Blob 存储能力（storage:blob），无法导入自定义音频。");
      return;
    }
    if (file.size <= 0) {
      setNotice("error", "音频文件为空，请选择有效的音频文件。");
      return;
    }
    if (file.size > MAX_BLOB_FILE_BYTES) {
      setNotice("error", `音频文件过大（${formatBytes(file.size)}），单文件上限为 8 MiB。`);
      return;
    }
    const contentType = resolveAudioMime(file.name, file.type);
    if (!contentType) {
      setNotice("error", "不支持该音频格式，仅支持 MP3、WAV、OGG、WebM 或 M4A。");
      return;
    }
    const quotaBytes = state.blobs.quotaBytes || DEFAULT_BLOB_QUOTA_BYTES;
    if (state.blobs.totalBytes + file.size > quotaBytes) {
      setNotice("error", `音频库剩余配额不足（已用 ${formatBytes(state.blobs.totalBytes)} / ${formatBytes(quotaBytes)}）。`);
      return;
    }

    state.uploadingBlob = true;
    bump("sounds");
    try {
      const bytes = await readFileAsBytes(file);
      if (disposed) return;
      const dataBase64 = bytesToBase64(bytes);
      const name = sanitizeBlobFileName(file.name);
      const meta = await ctx.storage.blobs.put({ name, contentType, dataBase64 });
      if (disposed) return;
      await refreshBlobs();
      setNotice("ok", `已导入自定义提示音「${displayBlobName(meta?.name || name)}」。`);
    } catch (err) {
      if (!disposed) {
        setNotice("error", `导入音频失败：${errorText(err)}`);
      }
    } finally {
      state.uploadingBlob = false;
      if (!disposed) bump("sounds");
    }
  }

  async function deleteBlobAudio(blobId, displayName) {
    if (disposed || !ctx?.storage?.blobs?.delete) return;
    try {
      await ctx.storage.blobs.delete(blobId);
      if (disposed) return;
      let configChanged = false;
      const targetSoundId = `blob:${blobId}`;
      for (const ev of EVENT_TYPES) {
        if (state.config.events[ev.id]?.soundId === targetSoundId) {
          state.config.events[ev.id].soundId = ev.defaultSound;
          configChanged = true;
        }
      }
      if (configChanged) {
        await persistConfig();
      }
      await refreshBlobs();
      setNotice("ok", `已删除自定义音频「${displayName || blobId}」。`);
    } catch (err) {
      if (!disposed) {
        setNotice("error", `删除音频失败：${errorText(err)}`);
      }
    }
  }

  async function previewSound(soundId) {
    if (disposed) return;
    if (!soundId || soundId === "none") {
      setNotice("warn", "当前选择为静音，未播放提示音。");
      return;
    }
    if (state.config.audio.masterVolume <= 0) {
      setNotice("warn", "当前总音量为 0%，请调高音量后试听。");
      return;
    }
    try {
      const res = await audioPlayer.play(soundId, state.config.audio.masterVolume, { replaceExisting: true });
      if (res.played) {
        setNotice("ok", `正在试听：${res.label}`);
      }
    } catch (err) {
      setNotice("error", `试听失败：${errorText(err)}`);
    }
  }

  function resolveSoundLabel(soundId) {
    if (!soundId || soundId === "none") return "静音";
    if (BUILTIN_SOUND_MAP[soundId]) return BUILTIN_SOUND_MAP[soundId].label;
    if (soundId.startsWith("blob:")) {
      const id = soundId.slice(5);
      const hit = state.blobs.items.find(item => item.id === id);
      return hit ? `自定义 · ${displayBlobName(hit.name)}` : "自定义音频";
    }
    return soundId;
  }

  async function sendToChannel(channel, notification) {
    const ch = normalizeChannel(channel);
    const label = CHANNEL_TYPE_MAP[ch.type]?.shortLabel || ch.type;
    const target = `${label} · ${ch.name || "未命名"}${ch.host ? ` (${ch.host})` : (ch.hasUrl ? " (已加密保存)" : " (未保存)")}`;
    let result;
    try {
      if (!ch.hasUrl && !(ch.type === "telegram" && ch.hasBotToken)) {
        throw new Error("渠道尚未保存加密凭据，请先在凭据库解锁状态下保存渠道");
      }
      const res = await coreRequest("notify.channel.send", {
        channelId: ch.id,
        type: ch.type,
        event: notification.event,
        title: notification.title,
        summary: notification.summary,
        sessionId: notification.sessionId,
        sessionLabel: notification.sessionLabel,
        timestampIso: notification.timestamp || formatIsoTimestamp(Date.now()),
        feishuMsgType: ch.feishuMsgType || undefined,
        chatId: ch.chatId || undefined,
        barkGroup: ch.barkGroup || undefined,
        barkSound: ch.barkSound || undefined,
        barkLevel: ch.barkLevel || undefined,
        dedupeKey: notification.dedupeKey || undefined,
      });
      const ok = res?.ok === true;
      const deduped = ok && res?.deduped === true;
      result = {
        ok,
        status: Number(res?.status) || 0,
        summary: errorText(res?.summary || (deduped ? "已投递，跳过重复发送" : ok ? "已送达" : "发送失败")),
        attempts: Number(res?.attempts) || 0,
        skipped: deduped || res?.inFlight === true,
      };
    } catch (err) {
      result = { ok: false, status: Number(err?.status || err?.statusCode) || 0, summary: errorText(err) };
    }
    const { ok, status, summary, attempts, skipped } = result;
    await appendAudit({
      kind: "webhook",
      event: notification.event,
      target,
      status: skipped ? "skipped" : ok ? "ok" : "failed",
      detail: [status && `HTTP ${status}`, summary, attempts > 0 && `尝试 ${attempts} 次`].filter(Boolean).join(" · "),
    });
    return result;
  }

  async function testSingleChannel(channelId) {
    const ch = state.config.channels.find(item => item.id === channelId);
    if (!ch || disposed) return null;
    state.testResults.set(channelId, { testing: true, ok: null, status: 0, summary: "正在发送测试推送…", at: Date.now() });
    bump("channels");
    const result = await sendToChannel(ch, {
      event: "test",
      title: "Webhook 连接测试",
      summary: "来自 KimiCode+ Webhook 推送与提示音插件的连通性测试消息。",
      sessionId: activeSessionId || "",
      sessionLabel: activeSessionId ? sanitizeSessionLabel(activeSessionId, sessionTitleCache.get(activeSessionId)) : "测试会话",
    });
    if (!disposed) {
      state.testResults.set(channelId, {
        testing: false,
        ok: result.ok,
        status: result.status,
        summary: result.summary,
        at: Date.now(),
      });
      setNotice(
        result.ok ? "ok" : "error",
        result.ok
          ? `「${ch.name}」测试推送成功（HTTP ${result.status}）。`
          : `「${ch.name}」测试推送失败：${result.summary}`,
      );
      bump("channels");
    }
    return result;
  }

  async function testAllEnabledChannels() {
    if (disposed) return { total: 0, succeeded: 0, failed: 0, results: [] };
    const enabledChannels = state.config.channels.filter(ch => ch.enabled);
    if (enabledChannels.length === 0) {
      setNotice("warn", "尚无已启用的推送渠道，请先添加并启用至少一个 Webhook 渠道。");
      return { total: 0, succeeded: 0, failed: 0, results: [] };
    }
    state.testingAll = true;
    bump("header", "channels");
    const settled = await Promise.all(enabledChannels.map(ch => testSingleChannel(ch.id)));
    state.testingAll = false;
    const valid = settled.filter(Boolean);
    const succeeded = valid.filter(r => r.ok).length;
    const failed = valid.length - succeeded;
    if (!disposed) {
      setNotice(
        failed === 0 ? "ok" : (succeeded > 0 ? "warn" : "error"),
        `批量测试完成：${succeeded}/${valid.length} 个渠道送达${failed > 0 ? `，${failed} 个失败` : ""}。`,
      );
      bump("header", "channels");
    }
    return { total: valid.length, succeeded, failed, results: valid };
  }

  function rememberEvent(key) {
    if (!key) return true;
    if (seenEventKeys.has(key)) return false;
    seenEventKeys.add(key);
    if (seenEventKeys.size > SEEN_EVENT_LIMIT) seenEventKeys.delete(seenEventKeys.values().next().value);
    return true;
  }

  function dispatchEvent(eventKind, {
    title, summary, sessionId = "", sessionLabel = "", eventKey = "", durationSec = null,
    outboundEvent = eventKind, nowMs = Date.now(),
  }) {
    if (disposed) return;
    const decision = evaluateFilterDecision({ eventKind, sessionId, durationSec, nowMs, config: state.config, cooldownMap });
    if (decision.skippedByDnd) {
      void appendAudit({ at: nowMs, kind: "filter", event: eventKind, target: "静默时段规则", status: "skipped", detail: decision.reason });
      return;
    }
    if (decision.allowWebhook) {
      const resolvedLabel = sessionLabel || sanitizeSessionLabel(sessionId, sessionTitleCache.get(sessionId));
      for (const channel of state.config.channels) {
        if (!channel.enabled || (channel.events.length && !channel.events.includes(eventKind))) continue;
        const dedupeKey = webhookDedupeKey(channel.id, eventKey);
        void sendToChannel(channel, {
          event: outboundEvent, title, summary, sessionId, sessionLabel: redact(resolvedLabel),
          timestamp: formatIsoTimestamp(nowMs), dedupeKey,
        });
      }
    }
    if (decision.allowSound && state.config.audio.masterVolume > 0) {
      void playEventSound(eventKind, decision.soundId, nowMs);
    }
  }

  async function playEventSound(event, soundId, at) {
    const target = `提示音 · ${resolveSoundLabel(soundId)}`;
    try {
      const result = await audioPlayer.play(soundId, state.config.audio.masterVolume);
      if (result.played) await appendAudit({ at, kind: "sound", event, target, status: "ok", detail: "已播放" });
    } catch (err) {
      await appendAudit({ at, kind: "sound", event, target, status: "failed", detail: errorText(err) });
    }
  }

  function rememberSessionMeta(session) {
    if (!session || typeof session !== "object") return;
    const id = typeof session.id === "string" ? session.id.trim() : "";
    if (!id) return;
    const title = typeof session.title === "string" ? session.title.trim() : "";
    if (title) sessionTitleCache.set(id, title);
    const busy = Boolean(session.busy || session.main_turn_active || session.mainTurnActive);
    if (busy && !turnStartedAt.has(id)) {
      turnStartedAt.set(id, { startedAt: Date.now(), turnId: "" });
    }
  }

  function isHistorical(timestamp) {
    return timestamp > 0 && timestamp < activatedAtMs - EVENT_REPLAY_GRACE_MS;
  }

  function notifyApproval(sessionId, interactionId, identity, pendingCount = 1, toolCategory = "") {
    const eventKey = (interactionId || identity) ? `approval:${sessionId}:${interactionId || identity}` : "";
    if (!rememberEvent(eventKey)) return;
    const { title, summary, sessionLabel } = buildMinimalApprovalNotification({
      sessionId, sessionTitle: sessionTitleCache.get(sessionId), pendingCount, toolCategory,
    });
    dispatchEvent("approval_needed", { title, summary, sessionId, sessionLabel, eventKey, outboundEvent: "approval_pending" });
  }

  function handleActivityEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const type = String(raw.type || "").trim();
    const sessionId = String(raw.session_id || raw.sessionId || "").trim();
    if (!sessionId) return;
    const turnId = String(raw.turn_id || raw.turnId || "").trim();
    const payload = raw.payload || {};
    const timestamp = stableEventTimestampMs(raw, payload);
    if (isHistorical(timestamp)) return;
    const nowMs = Date.now();
    const streamIdentity = eventStreamIdentityOf(payload) || eventStreamIdentityOf(raw);

    if (type === "turn.started") {
      turnStartedAt.set(sessionId, { startedAt: timestamp || nowMs, turnId });
      return;
    }
    if (type === "interaction.pending" && String(payload.status || "").toLowerCase() !== "ended") {
      const id = String(payload.interactionId || payload.interaction_id || "").trim();
      notifyApproval(sessionId, id, streamIdentity || timestamp, 1, payload.kind);
      return;
    }
    if (type !== "turn.ended" && type !== "turns.failed") return;

    const code = payload.errorCode ?? payload.error_code ?? payload.code;
    const status = payload.statusCode ?? payload.status_code;
    const stateName = String(payload.state || payload.status || "").toLowerCase();
    const failed = type === "turns.failed" || ["failed", "error"].includes(stateName) || Boolean(code) || Number(status) >= 400;
    const turnKey = buildTurnEventKey(sessionId, turnId, failed ? "failed" : "completed", timestamp, streamIdentity);
    const eventKey = type === "turns.failed"
      ? buildRequestErrorKey(sessionId, payload.requestId ?? payload.request_id, turnId, status, code, timestamp, streamIdentity)
      : turnKey;
    if (!rememberEvent(eventKey)) return;
    if (["canceled", "cancelled", "interrupted", "aborted"].includes(stateName) && !failed) return;

    const start = turnStartedAt.get(sessionId);
    const matchesStart = start && (!turnId || !start.turnId || start.turnId === turnId);
    if (matchesStart) turnStartedAt.delete(sessionId);
    const duration = payload.durationSec ?? payload.duration_sec ?? ((payload.durationMs ?? payload.duration_ms) / 1000);
    const durationSec = Number.isFinite(Number(duration)) ? Math.max(0, Math.round(Number(duration)))
      : matchesStart ? Math.max(0, Math.round(((timestamp || nowMs) - start.startedAt) / 1000)) : null;
    if (failed) {
      if (isQuotaErrorCode(status) || isQuotaErrorCode(code)) {
        markQuotaBlocked(sessionId, timestamp || nowMs, turnId ? turnKey : eventKey);
      }
      const detail = code ?? status;
      dispatchEvent("turn_error", {
        eventKey, title: type === "turns.failed" ? "会话回合请求失败" : "会话回合异常中断",
        summary: detail ? `接口返回异常代码 ${errorText(detail)}，回合已中断。` : "回合请求失败中断。",
        sessionId, durationSec, nowMs,
      });
      return;
    }
    const blockedAt = quotaBlockedSessions.get(sessionId);
    if (blockedAt !== undefined && (!timestamp || timestamp >= blockedAt)) {
      quotaBlockedSessions.delete(sessionId);
      recentFallbackRecoveries.set(sessionId, nowMs);
      if (recentFallbackRecoveries.size > SEEN_EVENT_LIMIT) {
        recentFallbackRecoveries.delete(recentFallbackRecoveries.keys().next().value);
      }
      dispatchEvent("quota_recovered", {
        eventKey: turnKey && `${turnKey}:recovery`, title: "429 额度已恢复并继续执行",
        summary: "此前触发 429 限流的会话已成功完成一个回合，额度恢复确认。", sessionId, nowMs,
      });
    }
    dispatchEvent("turn_completed", {
      eventKey, title: "长任务回合已完成", sessionId, durationSec, nowMs,
      summary: durationSec === null ? "主回合已完成。" : `本轮任务已完成，耗时 ${formatDurationSec(durationSec)}。`,
    });
  }

  function markQuotaBlocked(sessionId, timestamp, failureKey) {
    if (!rememberEvent(failureKey && `quota:${failureKey}`)) return;
    recentFallbackRecoveries.delete(sessionId);
    quotaBlockedSessions.set(sessionId, Math.max(quotaBlockedSessions.get(sessionId) || 0, timestamp));
  }

  function handleRecoveryEvent(raw) {
    if (disposed || raw?.type !== "recovery.resumed") return;
    const payload = raw.payload || {};
    const sessionId = String(raw.sessionId || raw.session_id || payload.sessionId || payload.session_id || "").trim();
    const timestamp = stableEventTimestampMs(raw, payload);
    if (isHistorical(timestamp)) return;
    const eventKey = buildRecoveryEventKey(eventStreamIdentityOf(raw) || eventStreamIdentityOf(payload), "", timestamp, sessionId);
    if (!rememberEvent(eventKey)) return;
    const blockedAt = quotaBlockedSessions.get(sessionId);
    if (blockedAt !== undefined && timestamp && timestamp < blockedAt) return;
    if (Date.now() - recentFallbackRecoveries.get(sessionId) < EVENT_REPLAY_GRACE_MS) return;
    quotaBlockedSessions.delete(sessionId);
    dispatchEvent("quota_recovered", {
      eventKey, title: "429 额度恢复并已自动续跑", sessionId,
      summary: (raw.mode || payload.mode) === "continue"
        ? "检测到额度恢复，已通过原生续跑继续未完成回合。" : "检测到额度恢复，已触发自动续跑。",
    });
  }

  function handleSessionEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const session = raw.session;
    if (session) rememberSessionMeta(session);
    const sessionId = String(session?.id || raw.sessionId || raw.session_id || activeSessionId || "").trim();
    const timestamp = stableEventTimestampMs(raw) || Date.parse(session?.updated_at || session?.updatedAt || "") || 0;
    if (!sessionId || isHistorical(timestamp)) return;
    if (Array.isArray(raw.approvals)) {
      for (const approval of raw.approvals) {
        const id = String(approval?.id || "").trim();
        if (id && !isHistorical(stableEventTimestampMs(approval))) notifyApproval(sessionId, id, "", raw.approvals.length);
      }
    }
    const turn = Array.isArray(raw.turns) ? raw.turns.at(-1) : null;
    const sessionError = raw.error || session?.error;
    const error = sessionError || turn?.error;
    if (!error || !(isQuotaErrorCode(error.statusCode ?? error.status_code) || isQuotaErrorCode(error.code ?? error))) return;
    const errorTs = stableEventTimestampMs(error, sessionError ? null : turn) || timestamp;
    if (isHistorical(errorTs)) return;
    const key = (!sessionError && buildTurnEventKey(sessionId, turn?.id || turn?.turnId || turn?.turn_id, "failed", errorTs))
      || `session-error:${sessionId}:${eventStreamIdentityOf(raw) || error.message || error.code || 429}`;
    markQuotaBlocked(sessionId, errorTs || Date.now(), key);
  }

  async function pollSessionsMetadata() {
    if (disposed || !ctx?.core?.request) return;
    try {
      const res = await ctx.core.request("sessions.list");
      if (disposed) return;
      const items = Array.isArray(res?.items) ? res.items : (Array.isArray(res) ? res : []);
      for (const item of items) {
        rememberSessionMeta(item);
      }
    } catch {
      // ignore if sessions.list unavailable
    }
  }

  function syncActiveSessionSubscription(nextId) {
    const clean = typeof nextId === "string" ? nextId.trim() : "";
    if (clean === activeSessionId && activeSessionSub) return;
    if (activeSessionSub) {
      try { activeSessionSub.dispose?.(); } catch {}
      activeSessionSub = null;
    }
    activeSessionId = clean;
    if (clean && !disposed) {
      activeSessionSub = safeSubscribe(ctx, `session:${clean}`, handleSessionEvent);
    }
  }

  function onActiveSessionWindowEvent() {
    if (disposed) return;
    syncActiveSessionSubscription(getActiveSessionId(ctx));
  }

  function startEditChannel(channel = null) {
    state.channelFormError = "";
    if (!state.vaultLoaded) {
      void refreshVaultStatus();
    }
    if (channel) {
      state.editingChannelId = channel.id;
      state.channelDraft = normalizeChannel(channel);
    } else {
      state.editingChannelId = "__new__";
      state.channelDraft = normalizeChannel({
        id: generateId("ch"),
        name: "",
        type: "feishu",
        enabled: true,
        events: EVENT_TYPES.map(e => e.id),
      });
    }
    bump("channels");
  }

  function cancelEditChannel() {
    state.editingChannelId = null;
    state.channelDraft = null;
    state.channelFormError = "";
    bump("channels");
  }

  async function saveChannelDraft() {
    if (disposed || !state.channelDraft || state.saving) return;
    const checked = validateChannelDraft(state.channelDraft);
    if (!checked.ok) {
      state.channelFormError = checked.error;
      bump("channels");
      return;
    }
    if (!state.vaultLoaded) {
      await refreshVaultStatus();
      if (disposed) return;
    }
    if (!state.vaultUnlocked) {
      state.channelFormError = "凭据库已锁定，请先在凭据页解锁后再保存渠道凭据。";
      bump("channels");
      return;
    }
    state.saving = true;
    state.channelFormError = "";
    bump("channels");
    try {
      const nextCh = checked.channel;
      const secretInput = checked.secretInput || {};
      const saveParams = {
        channelId: nextCh.id,
        type: nextCh.type,
      };
      if (typeof secretInput.url === "string" && secretInput.url) saveParams.url = secretInput.url;
      if (typeof secretInput.botToken === "string" && secretInput.botToken) saveParams.botToken = secretInput.botToken;
      if (typeof secretInput.secret === "string" && secretInput.secret) saveParams.secret = secretInput.secret;
      if (secretInput.clearSecret === true) saveParams.clearSecret = true;
      const saveRes = await coreRequest("notify.channel.save", saveParams);
      if (disposed) return;
      const summary = saveRes?.channel && typeof saveRes.channel === "object" ? saveRes.channel : null;
      if (summary) {
        nextCh.hasUrl = Boolean(summary.hasUrl);
        nextCh.hasBotToken = Boolean(summary.hasBotToken);
        nextCh.hasSecret = Boolean(summary.hasSecret);
        nextCh.host = typeof summary.host === "string" ? summary.host : nextCh.host;
      } else {
        nextCh.hasUrl = nextCh.hasUrl || Boolean(saveParams.url);
        nextCh.hasBotToken = nextCh.hasBotToken || Boolean(saveParams.botToken);
        nextCh.hasSecret = nextCh.hasSecret || Boolean(saveParams.secret);
      }
      const idx = state.config.channels.findIndex(item => item.id === nextCh.id);
      if (idx >= 0) {
        state.config.channels = state.config.channels.map((item, i) => (i === idx ? nextCh : item));
      } else {
        state.config.channels = [...state.config.channels, nextCh];
      }
      await persistConfig();
      if (disposed) return;
      state.editingChannelId = null;
      state.channelDraft = null;
      state.channelDraftSecret = null;
      setNotice("ok", `已保存推送渠道「${nextCh.name}」，凭据已加密写入凭据库。`);
      bump("header", "tabs", "channels");
    } catch (err) {
      if (!disposed) {
        state.channelFormError = `保存失败：${errorText(err)}`;
        bump("channels");
      }
    } finally {
      state.saving = false;
      if (!disposed) bump("channels");
    }
  }

  function switchChannelDraftType(typeId) {
    const draft = state.channelDraft;
    if (!draft || draft.type === typeId) return;
    const typeChanged = draft.originalType !== typeId;
    draft.type = typeId;
    if (typeChanged) {
      clearChannelCredentialFields(draft);
      state.channelFormError = "渠道类型已切换，请重新填写新类型的地址或 Bot Token 后保存。";
    }
    bump("channels");
  }

  async function toggleChannelEnabled(channelId, enabled) {
    if (disposed) return;
    state.config.channels = state.config.channels.map(ch => (
      ch.id === channelId ? { ...ch, enabled: Boolean(enabled) } : ch
    ));
    bump("header", "tabs", "channels");
    try {
      await persistConfig();
    } catch (err) {
      setNotice("error", `保存渠道状态失败：${errorText(err)}`);
    }
  }

  async function deleteChannel(channelId) {
    if (disposed) return;
    const target = state.config.channels.find(ch => ch.id === channelId);
    if (state.vaultLoaded && state.vaultUnlocked) {
      try {
        await coreRequest("notify.channel.delete", { channelId });
        if (disposed) return;
      } catch (err) {
        setNotice("error", `删除渠道凭据失败：${errorText(err)}`);
        return;
      }
    }
    state.config.channels = state.config.channels.filter(ch => ch.id !== channelId);
    state.testResults.delete(channelId);
    if (state.editingChannelId === channelId) {
      state.editingChannelId = null;
      state.channelDraft = null;
    }
    bump("header", "tabs", "channels");
    try {
      await persistConfig();
      setNotice("ok", `已删除推送渠道${target?.name ? `「${target.name}」` : ""}${state.vaultUnlocked ? "及其加密凭据" : ""}。`);
    } catch (err) {
      setNotice("error", `删除渠道失败：${errorText(err)}`);
    }
  }

  async function updateEventRule(eventId, patch) {
    if (disposed || !state.config.events[eventId]) return;
    state.config.events[eventId] = {
      ...state.config.events[eventId],
      ...patch,
    };
    bump("rules");
    try {
      await persistConfig();
    } catch (err) {
      setNotice("error", `保存事件规则失败：${errorText(err)}`);
    }
  }

  async function saveFilterDraft() {
    if (disposed || !state.filterDraft) return;
    const minDur = Number(String(state.filterDraft.minTurnDurationSec ?? "").trim());
    const cd = Number(String(state.filterDraft.cooldownSec ?? "").trim());
    if (!Number.isFinite(minDur) || minDur < 0 || minDur > 3600) {
      state.filterFormError = "最小运行耗时阈值须在 0–3600 秒之间";
      bump("rules");
      return;
    }
    if (!Number.isFinite(cd) || cd < 0 || cd > 3600) {
      state.filterFormError = "防抖冷却时间须在 0–3600 秒之间";
      bump("rules");
      return;
    }
    state.filterFormError = "";
    state.config.filters = {
      minTurnDurationSec: Math.round(minDur),
      cooldownSec: Math.round(cd),
      dndEnabled: Boolean(state.filterDraft.dndEnabled),
      dndStart: normalizeHHMM(state.filterDraft.dndStart, "23:00"),
      dndEnd: normalizeHHMM(state.filterDraft.dndEnd, "08:00"),
      dndAllowUrgent: Boolean(state.filterDraft.dndAllowUrgent),
    };
    state.filterDraft = { ...state.config.filters };
    try {
      await persistConfig();
      setNotice("ok", "过滤与静默时段规则已保存并生效。");
    } catch (err) {
      setNotice("error", `保存规则失败：${errorText(err)}`);
    }
    bump("header", "rules");
  }

  async function setMasterVolume(nextVol) {
    if (disposed) return;
    state.config.audio.masterVolume = clampInt(nextVol, 0, 100, 70);
    bump("sounds");
    try {
      await persistConfig();
    } catch {
      // ignore transient volume save error
    }
  }

  function renderSurface(container, { surface = "right-panel" } = {}) {
    const doc = container.ownerDocument || document;
    const host = doc.createElement("div");
    host.className = "ekdp-notifier-host";
    host.style.cssText = surface === "settings"
      ? "display:flex;flex-direction:column;width:100%;min-height:460px;"
      : "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%;";
    container.replaceChildren(host);

    const shadow = host.attachShadow({ mode: "open" });
    const styleEl = doc.createElement("style");
    styleEl.textContent = PANEL_CSS;

    const shell = el(doc, "div", { class: `nt-shell ${surface === "settings" ? "is-settings" : ""}` });
    const headSlot = el(doc, "div", { class: "nt-head" });
    const tabsSlot = el(doc, "div", { class: "nt-tabs", role: "tablist", "aria-label": "推送与提示音分区" });
    const noticeWrap = el(doc, "div", { class: "nt-notice-wrap", hidden: true });
    const bodyEl = el(doc, "div", { class: "nt-body" });

    const channelsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel" });
    const rulesPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const soundsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });
    const logsPane = el(doc, "div", { class: "nt-pane", role: "tabpanel", hidden: true });

    bodyEl.append(channelsPane, rulesPane, soundsPane, logsPane);
    shell.append(headSlot, tabsSlot, noticeWrap, bodyEl);
    shadow.append(styleEl, shell);

    const stopTheme = observeHostTheme(ctx, doc, scheme => {
      host.setAttribute("data-scheme", scheme);
    });

    const renderedVersions = {
      header: -1,
      notice: -1,
      tabs: -1,
      channels: -1,
      rules: -1,
      sounds: -1,
      logs: -1,
    };

    function renderHeader() {
      const enabledCount = state.config.channels.filter(c => c.enabled).length;
      const inDnd = state.config.filters.dndEnabled
        && isWithinDndWindow(new Date(), state.config.filters.dndStart, state.config.filters.dndEnd);
      const pillClass = inDnd
        ? "is-warn"
        : (enabledCount > 0 ? "is-ok" : "");
      const pillText = inDnd
        ? `静默时段中（${state.config.filters.dndStart}–${state.config.filters.dndEnd}）`
        : (enabledCount > 0 ? `已启用 ${enabledCount} 渠道` : "未启用渠道");

      headSlot.replaceChildren(
        el(doc, "div", { class: "nt-head-left" }, [
          el(doc, "span", { class: "nt-head-icon" }, [createSvg(doc, ICONS.bell, 16)]),
          el(doc, "div", { class: "nt-title-wrap" }, [
            el(doc, "div", { class: "nt-title-row" }, [
              el(doc, "h2", { class: "nt-title", text: "Webhook 推送与提示音" }),
              el(doc, "span", { class: `nt-pill ${pillClass}`, role: "status", text: pillText }),
            ]),
            el(doc, "span", {
              class: "nt-sub",
              text: "多渠道 HTTPS 外推 · 精细过滤 · 自定义 Blob 提示音",
            }),
          ]),
        ]),
        el(doc, "button", {
          type: "button",
          class: "nt-btn is-xs",
          disabled: state.testingAll || enabledCount === 0,
          onClick: () => { void testAllEnabledChannels(); },
        }, [createSvg(doc, ICONS.send, 12), state.testingAll ? "测试中…" : "测试推送"]),
      );
    }

    function renderNotice() {
      if (!state.notice) {
        noticeWrap.hidden = true;
        noticeWrap.replaceChildren();
        return;
      }
      noticeWrap.hidden = false;
      const toneClass = state.notice.tone === "error"
        ? "is-error"
        : (state.notice.tone === "warn" ? "is-warn" : "is-ok");
      noticeWrap.replaceChildren(
        el(doc, "div", {
          class: `nt-notice ${toneClass}`,
          role: state.notice.tone === "error" ? "alert" : "status",
        }, [
          el(doc, "span", { text: state.notice.text }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-ghost is-xs",
            text: "关闭",
            onClick: () => setNotice("", ""),
          }),
        ]),
      );
    }

    function renderTabs() {
      const defs = [
        { id: "channels", label: "渠道", count: state.config.channels.length },
        { id: "rules", label: "规则", count: null },
        { id: "sounds", label: "提示音", count: state.blobs.items.length },
        { id: "logs", label: "日志", count: state.auditLog.length },
      ];
      tabsSlot.replaceChildren(
        ...defs.map(tab => el(doc, "button", {
          type: "button",
          class: "nt-tab",
          role: "tab",
          "aria-selected": state.activeTab === tab.id ? "true" : "false",
          onClick: () => {
            if (state.activeTab === tab.id) return;
            state.activeTab = tab.id;
            bump("tabs");
          },
        }, [
          tab.label,
          tab.count !== null ? el(doc, "span", { class: "nt-tab-count", text: String(tab.count) }) : null,
        ])),
      );
      channelsPane.hidden = state.activeTab !== "channels";
      rulesPane.hidden = state.activeTab !== "rules";
      soundsPane.hidden = state.activeTab !== "sounds";
      logsPane.hidden = state.activeTab !== "logs";
    }

    function buildChannelEditor() {
      const draft = state.channelDraft;
      const typeMeta = CHANNEL_TYPE_MAP[draft.type] || CHANNEL_TYPE_MAP.custom;
      const isNew = state.editingChannelId === "__new__";
      const keepPlaceholder = "留空则保留已加密保存的凭据";
      const credentialHint = state.vaultUnlocked
        ? "凭据将加密写入核心凭据库，本插件不再保存明文。"
        : "凭据库已锁定：请先解锁凭据库再保存或修改凭据。";

      const previewEl = el(doc, "div", {
        class: "nt-url-preview",
        text: `凭据状态：${draft.hasUrl ? `已加密保存 · ${draft.host || "HTTPS 端点"}` : (draft.hasBotToken ? "已加密保存 · Telegram Bot Token" : "未保存")}`,
      });
      const syncPreview = () => {
        previewEl.textContent = `凭据状态：${draft.hasUrl ? `已加密保存 · ${draft.host || "HTTPS 端点"}` : (draft.hasBotToken ? "已加密保存 · Telegram Bot Token" : "未保存")}`;
      };

      const fields = [
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "span", { class: "nt-label", text: "渠道模板" }),
          el(doc, "div", { class: "nt-tpl-grid" }, CHANNEL_TYPES.map(t => el(doc, "button", {
            type: "button",
            class: "nt-tpl-btn",
            "aria-pressed": draft.type === t.id ? "true" : "false",
            text: t.label,
            onClick: () => switchChannelDraftType(t.id),
          }))),
          el(doc, "p", { class: "nt-hint", text: typeMeta.hint }),
          el(doc, "div", { class: "nt-chip-row" }, [
            el(doc, "span", {
              class: `nt-pill ${state.vaultUnlocked ? "is-ok" : "is-warn"}`,
              text: state.vaultUnlocked ? "凭据库已解锁" : "凭据库已锁定",
            }),
            el(doc, "span", { class: "nt-pill", text: draft.hasUrl ? `已加密保存 · ${draft.host || "HTTPS 端点"}` : "未保存" }),
          ]),
          el(doc, "p", { class: "nt-hint", text: credentialHint }),
        ]),
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "label", { class: "nt-label", text: "渠道名称" }),
          el(doc, "input", {
            type: "text",
            class: "nt-input",
            placeholder: `例如：研发群${typeMeta.shortLabel}机器人`,
            value: draft.name,
            onInput: e => { draft.name = e.target.value; },
          }),
        ]),
      ];

      if (draft.type === "telegram") {
        fields.push(
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: `Bot Token（${draft.hasBotToken ? "已加密保存，可留空保留" : "尚未保存"}）` }),
            el(doc, "input", {
              type: "password",
              class: "nt-input is-mono",
              autocomplete: "off",
              placeholder: draft.hasBotToken ? keepPlaceholder : "123456789:AAH...",
              value: "",
              onInput: e => { draft.botToken = e.target.value; },
            }),
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "目标 Chat ID" }),
            el(doc, "input", {
              type: "text",
              class: "nt-input is-mono",
              placeholder: "例如：-1001234567890 或 123456789",
              value: draft.chatId,
              onInput: e => { draft.chatId = e.target.value; },
            }),
          ]),
        );
      } else {
        fields.push(
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: `Webhook 地址（仅允许 https://，${draft.hasUrl ? `已加密保存 · ${draft.host || "HTTPS 端点"}` : "尚未保存"}）` }),
            el(doc, "input", {
              type: "password",
              class: "nt-input is-mono",
              autocomplete: "off",
              placeholder: draft.hasUrl ? keepPlaceholder : typeMeta.placeholder,
              value: "",
              onInput: e => { draft.url = e.target.value; },
            }),
          ]),
        );
      }

      if (draft.type === "feishu") {
        fields.push(
          el(doc, "div", { class: "nt-grid2" }, [
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "消息格式" }),
              el(doc, "select", {
                class: "nt-select",
                value: draft.feishuMsgType,
                onChange: e => { draft.feishuMsgType = e.target.value === "text" ? "text" : "interactive"; },
              }, [
                el(doc, "option", { value: "interactive", text: "交互卡片（interactive）" }),
                el(doc, "option", { value: "text", text: "纯文本（text）" }),
              ]),
            ]),
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: `签名校验 Secret（可选，${draft.hasSecret ? "已加密保存，可留空保留" : "留空则不加签"}）` }),
              el(doc, "input", {
                type: "password",
                class: "nt-input is-mono",
                autocomplete: "off",
                placeholder: draft.hasSecret ? keepPlaceholder : "留空则不加签",
                value: "",
                onInput: e => { draft.secret = e.target.value; },
              }),
            ]),
          ]),
        );
      } else if (draft.type === "dingtalk") {
        fields.push(
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: `加签密钥 Secret（可选 SEC...，${draft.hasSecret ? "已加密保存，可留空保留" : "留空则不加签"}）` }),
            el(doc, "input", {
              type: "password",
              class: "nt-input is-mono",
              autocomplete: "off",
              placeholder: draft.hasSecret ? keepPlaceholder : "留空则不附加 timestamp 与 sign 参数",
              value: "",
              onInput: e => { draft.secret = e.target.value; },
            }),
          ]),
        );
      } else if (draft.type === "bark") {
        fields.push(
          el(doc, "div", { class: "nt-grid2" }, [
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "分组 group（可选）" }),
              el(doc, "input", {
                type: "text",
                class: "nt-input",
                placeholder: "默认 KimiCode+",
                value: draft.barkGroup,
                onInput: e => { draft.barkGroup = e.target.value; },
              }),
            ]),
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "铃声 sound（可选）" }),
              el(doc, "input", {
                type: "text",
                class: "nt-input",
                placeholder: "例如：minuet / bell",
                value: draft.barkSound,
                onInput: e => { draft.barkSound = e.target.value; },
              }),
            ]),
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "通知级别 level（可选）" }),
            el(doc, "select", {
              class: "nt-select",
              value: draft.barkLevel,
              onChange: e => { draft.barkLevel = e.target.value; },
            }, BARK_LEVELS.map(lv => el(doc, "option", { value: lv.value, text: lv.label }))),
          ]),
        );
      } else if (draft.type === "custom") {
        fields.push(
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "span", { class: "nt-label", text: "标准 JSON 载荷结构" }),
            el(doc, "pre", {
              class: "nt-code",
              text: JSON.stringify({
                source: "kimicode-plus",
                event: "turn_completed",
                title: "长任务回合已完成",
                summary: "本轮任务已完成，耗时 1 分 12 秒。",
                sessionId: "sess_...",
                timestamp: "2026-12-03T08:30:00.000Z",
              }, null, 2),
            }),
          ]),
        );
      }

      fields.push(
        previewEl,
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "span", { class: "nt-label", text: "订阅事件" }),
          el(doc, "div", { class: "nt-check-grid" }, EVENT_TYPES.map(ev => el(doc, "label", { class: "nt-check-row" }, [
            el(doc, "input", {
              type: "checkbox",
              checked: draft.events.includes(ev.id),
              onChange: e => {
                if (e.target.checked) {
                  if (!draft.events.includes(ev.id)) draft.events.push(ev.id);
                } else {
                  draft.events = draft.events.filter(id => id !== ev.id);
                }
              },
            }),
            ev.label,
          ]))),
        ]),
      );

      if (state.channelFormError) {
        fields.push(el(doc, "div", { class: "nt-test-res is-error", role: "alert", text: state.channelFormError }));
      }

      fields.push(
        el(doc, "div", { class: "nt-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary",
            disabled: state.saving,
            text: state.saving ? "保存中…" : (isNew ? "保存渠道" : "更新渠道"),
            onClick: () => { void saveChannelDraft(); },
          }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn",
            text: "取消",
            onClick: cancelEditChannel,
          }),
        ]),
      );

      return el(doc, "div", { class: "nt-card is-editor" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "strong", { text: isNew ? "新增推送渠道" : `编辑渠道：${draft.name || "未命名"}` }),
          el(doc, "span", { class: "nt-sec-sub", text: "出站经核心 netproxy 校验 TLS 与 SSRF" }),
        ]),
        ...fields,
      ]);
    }

    function renderChannelsPane() {
      const nodes = [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "外部 Webhook 渠道" }),
          state.channelDraft
            ? null
            : el(doc, "button", {
              type: "button",
              class: "nt-btn is-primary is-xs",
              onClick: () => startEditChannel(null),
            }, [createSvg(doc, ICONS.plus, 12), "添加渠道"]),
        ]),
      ];

      if (state.channelDraft) {
        nodes.push(buildChannelEditor());
      }

      if (state.config.channels.length === 0 && !state.channelDraft) {
        nodes.push(
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "尚未配置外部 Webhook 推送渠道" }),
            el(doc, "p", { text: "支持飞书、钉钉、Telegram、Bark 与通用 HTTPS Webhook。系统桌面基础弹窗仍由官方设置管理，本插件专注外部外推、精细过滤与自定义提示音。" }),
            el(doc, "div", { class: "nt-actions" }, [
              el(doc, "button", {
                type: "button",
                class: "nt-btn is-primary",
                onClick: () => startEditChannel(null),
              }, [createSvg(doc, ICONS.plus, 13), "添加第一个推送渠道"]),
            ]),
          ]),
        );
      } else {
        for (const ch of state.config.channels) {
          const typeMeta = CHANNEL_TYPE_MAP[ch.type] || CHANNEL_TYPE_MAP.custom;
          const testRes = state.testResults.get(ch.id);
          const eventChips = (ch.events || []).map(evId => (
            el(doc, "span", { class: "nt-chip", text: EVENT_TYPE_MAP[evId]?.label || evId })
          ));
          if ((ch.type === "feishu" || ch.type === "dingtalk") && ch.secret) {
            eventChips.push(el(doc, "span", { class: "nt-chip", text: "HMAC 加签" }));
          }
          if (ch.type === "feishu") {
            eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.feishuMsgType === "text" ? "纯文本" : "卡片" }));
          }
          if (ch.type === "bark" && ch.barkLevel) {
            eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.barkLevel }));
          }

          nodes.push(
            el(doc, "div", { class: `nt-card ${ch.enabled ? "" : "is-muted"}` }, [
              el(doc, "div", { class: "nt-card-top" }, [
                el(doc, "div", { class: "nt-card-title-row" }, [
                  el(doc, "span", { class: "nt-pill is-accent", text: typeMeta.shortLabel }),
                  el(doc, "span", { class: "nt-card-title", text: ch.name || "未命名渠道" }),
                ]),
                el(doc, "label", { class: "nt-switch" }, [
                  el(doc, "input", {
                    type: "checkbox",
                    checked: ch.enabled,
                    "aria-label": `启用 ${ch.name}`,
                    onChange: e => { void toggleChannelEnabled(ch.id, e.target.checked); },
                  }),
                  ch.enabled ? "已启用" : "已停用",
                ]),
              ]),
              el(doc, "div", { class: "nt-url-preview", text: describeChannelTarget(ch) }),
              el(doc, "div", { class: "nt-chip-row" }, eventChips),
              testRes
                ? el(doc, "div", {
                  class: `nt-test-res ${testRes.testing ? "" : (testRes.ok ? "is-ok" : "is-error")}`,
                  role: testRes.ok === false ? "alert" : "status",
                  text: testRes.testing
                    ? testRes.summary
                    : `${testRes.ok ? "成功" : "失败"}${testRes.status ? ` · HTTP ${testRes.status}` : ""} · ${testRes.summary}`,
                })
                : null,
              el(doc, "div", { class: "nt-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  disabled: Boolean(testRes?.testing),
                  onClick: () => { void testSingleChannel(ch.id); },
                }, [createSvg(doc, ICONS.send, 12), testRes?.testing ? "发送中…" : "发送测试推送"]),
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  onClick: () => startEditChannel(ch),
                }, [createSvg(doc, ICONS.edit, 12), "编辑"]),
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-danger is-xs",
                  onClick: () => { void deleteChannel(ch.id); },
                }, [createSvg(doc, ICONS.trash, 12), "删除"]),
              ]),
            ]),
          );
        }
      }

      channelsPane.replaceChildren(...nodes);
    }

    function buildSoundOptions(doc, currentSoundId) {
      const opts = BUILTIN_SOUNDS.map(item => el(doc, "option", {
        value: item.id,
        text: item.label,
      }));
      for (const blob of state.blobs.items) {
        opts.push(el(doc, "option", {
          value: `blob:${blob.id}`,
          text: `自定义：${displayBlobName(blob.name)}`,
        }));
      }
      if (
        currentSoundId
        && !BUILTIN_SOUND_MAP[currentSoundId]
        && !state.blobs.items.some(b => `blob:${b.id}` === currentSoundId)
      ) {
        opts.push(el(doc, "option", {
          value: currentSoundId,
          text: "已移除的自定义音频",
        }));
      }
      return opts;
    }

    function renderRulesPane() {
      if (!state.filterDraft) {
        state.filterDraft = { ...state.config.filters };
      }
      const fDraft = state.filterDraft;
      const inDnd = fDraft.dndEnabled && isWithinDndWindow(new Date(), fDraft.dndStart, fDraft.dndEnd);

      const eventCards = EVENT_TYPES.map(ev => {
        const rule = state.config.events[ev.id] || { webhook: true, sound: true, soundId: ev.defaultSound };
        return el(doc, "div", { class: "nt-card" }, [
          el(doc, "div", { class: "nt-card-top" }, [
            el(doc, "div", { class: "nt-card-title-row" }, [
              el(doc, "span", { class: "nt-card-title", text: ev.label }),
              ev.urgent ? el(doc, "span", { class: "nt-pill is-warn", text: "高优" }) : null,
            ]),
          ]),
          el(doc, "p", { class: "nt-hint", text: ev.desc }),
          el(doc, "div", { class: "nt-event-controls" }, [
            el(doc, "label", { class: "nt-switch" }, [
              el(doc, "input", {
                type: "checkbox",
                checked: rule.webhook,
                onChange: e => { void updateEventRule(ev.id, { webhook: e.target.checked }); },
              }),
              "Webhook 外推",
            ]),
            el(doc, "label", { class: "nt-switch" }, [
              el(doc, "input", {
                type: "checkbox",
                checked: rule.sound,
                onChange: e => { void updateEventRule(ev.id, { sound: e.target.checked }); },
              }),
              "播放提示音",
            ]),
          ]),
          el(doc, "div", { class: "nt-sound-pick" }, [
            el(doc, "select", {
              class: "nt-select",
              "aria-label": `${ev.label} 绑定提示音`,
              disabled: !rule.sound,
              value: rule.soundId,
              onChange: e => { void updateEventRule(ev.id, { soundId: e.target.value }); },
            }, buildSoundOptions(doc, rule.soundId)),
            el(doc, "button", {
              type: "button",
              class: "nt-btn is-xs",
              disabled: !rule.sound || rule.soundId === "none",
              onClick: () => { void previewSound(rule.soundId); },
            }, [createSvg(doc, ICONS.play, 11), "试听"]),
          ]),
        ]);
      });

      const filterCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "耗时阈值与防抖过滤" }),
        ]),
        el(doc, "div", { class: "nt-grid2" }, [
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "回合完成最小耗时（秒）" }),
            el(doc, "input", {
              type: "number",
              min: "0",
              max: "3600",
              class: "nt-input",
              value: String(fDraft.minTurnDurationSec),
              onInput: e => { fDraft.minTurnDurationSec = e.target.value; },
            }),
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "同会话同事件冷却（秒）" }),
            el(doc, "input", {
              type: "number",
              min: "0",
              max: "3600",
              class: "nt-input",
              value: String(fDraft.cooldownSec),
              onInput: e => { fDraft.cooldownSec = e.target.value; },
            }),
          ]),
        ]),
        el(doc, "p", { class: "nt-hint", text: "短于最小耗时的普通问答不会触发「长任务回合完成」；冷却窗口内同一会话相同事件最多推送 1 次。" }),
      ]);

      const dndCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-card-top" }, [
          el(doc, "div", { class: "nt-card-title-row" }, [
            createSvg(doc, ICONS.moon, 14),
            el(doc, "h3", { class: "nt-sec-title", text: "静默时段（免打扰）" }),
            inDnd ? el(doc, "span", { class: "nt-pill is-warn", text: "当前生效" }) : null,
          ]),
          el(doc, "label", { class: "nt-switch" }, [
            el(doc, "input", {
              type: "checkbox",
              checked: fDraft.dndEnabled,
              onChange: e => { fDraft.dndEnabled = e.target.checked; bump("rules"); },
            }),
            fDraft.dndEnabled ? "已开启" : "已关闭",
          ]),
        ]),
        el(doc, "div", { class: "nt-grid2" }, [
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "开始时间" }),
            el(doc, "input", {
              type: "time",
              class: "nt-input",
              disabled: !fDraft.dndEnabled,
              value: fDraft.dndStart,
              onInput: e => { fDraft.dndStart = e.target.value; },
            }),
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "结束时间（支持跨午夜）" }),
            el(doc, "input", {
              type: "time",
              class: "nt-input",
              disabled: !fDraft.dndEnabled,
              value: fDraft.dndEnd,
              onInput: e => { fDraft.dndEnd = e.target.value; },
            }),
          ]),
        ]),
        el(doc, "label", { class: "nt-check-row" }, [
          el(doc, "input", {
            type: "checkbox",
            checked: fDraft.dndAllowUrgent,
            disabled: !fDraft.dndEnabled,
            onChange: e => { fDraft.dndAllowUrgent = e.target.checked; },
          }),
          "静默期内仅跳过普通完成/恢复通知，仍放行审批与报错",
        ]),
        state.filterFormError
          ? el(doc, "div", { class: "nt-test-res is-error", role: "alert", text: state.filterFormError })
          : null,
        el(doc, "div", { class: "nt-actions" }, [
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary",
            text: "保存过滤与静默规则",
            onClick: () => { void saveFilterDraft(); },
          }),
        ]),
      ]);

      rulesPane.replaceChildren(
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "分事件推送与提示音策略" }),
          el(doc, "span", { class: "nt-sec-sub", text: "4 类核心事件" }),
        ]),
        ...eventCards,
        filterCard,
        dndCard,
      );
    }

    function renderSoundsPane() {
      const volValueLabel = el(doc, "span", {
        class: "nt-slider-val",
        text: `${state.config.audio.masterVolume}%`,
      });
      const volumeCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-card-top" }, [
          el(doc, "div", { class: "nt-card-title-row" }, [
            createSvg(doc, ICONS.volume, 14),
            el(doc, "h3", { class: "nt-sec-title", text: "总音量控制" }),
          ]),
          el(doc, "span", { class: "nt-sec-sub", text: "同时作用于内置与自定义提示音" }),
        ]),
        el(doc, "div", { class: "nt-slider-row" }, [
          el(doc, "input", {
            type: "range",
            min: "0",
            max: "100",
            step: "1",
            class: "nt-slider",
            "aria-label": "提示音总音量",
            value: String(state.config.audio.masterVolume),
            onInput: e => {
              const v = clampInt(e.target.value, 0, 100, 70);
              state.config.audio.masterVolume = v;
              volValueLabel.textContent = `${v}%`;
            },
            onChange: e => {
              void setMasterVolume(e.target.value);
            },
          }),
          volValueLabel,
        ]),
      ]);

      const builtinCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "内置合成提示音（Web Audio）" }),
          el(doc, "span", { class: "nt-sec-sub", text: "零外部依赖" }),
        ]),
        el(doc, "div", { class: "nt-list" }, BUILTIN_SOUNDS.filter(s => s.id !== "none").map(sound => (
          el(doc, "div", { class: "nt-row" }, [
            el(doc, "div", { class: "nt-row-main" }, [
              el(doc, "span", { class: "nt-row-title", text: sound.label }),
              el(doc, "span", { class: "nt-row-sub", text: sound.desc }),
            ]),
            el(doc, "button", {
              type: "button",
              class: "nt-btn is-xs",
              onClick: () => { void previewSound(sound.id); },
            }, [createSvg(doc, ICONS.play, 11), "试听"]),
          ])
        ))),
      ]);

      const quotaBytes = Math.max(1, state.blobs.quotaBytes || DEFAULT_BLOB_QUOTA_BYTES);
      const usedPct = Math.min(100, Math.round((state.blobs.totalBytes / quotaBytes) * 100));
      const fillClass = usedPct >= 90 ? "is-danger" : (usedPct >= 70 ? "is-warn" : "");

      const fileInput = el(doc, "input", {
        type: "file",
        accept: ".mp3,.wav,.ogg,.webm,.m4a,audio/*",
        class: "nt-file-input",
        onChange: e => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (picked) void uploadAudioFile(picked);
        },
      });

      const blobChildren = [
        fileInput,
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "自定义音频库（独立 Blob 存储）" }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary is-xs",
            disabled: !state.blobs.supported || state.uploadingBlob,
            onClick: () => fileInput.click(),
          }, [createSvg(doc, ICONS.upload, 12), state.uploadingBlob ? "导入中…" : "导入本地音频"]),
        ]),
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "span", {
            class: "nt-sec-sub",
            text: `存储配额：${formatBytes(state.blobs.totalBytes)} / ${formatBytes(quotaBytes)}（${usedPct}%）`,
          }),
          el(doc, "span", { class: "nt-sec-sub", text: `${state.blobs.items.length} 个音频` }),
        ]),
        el(doc, "div", { class: "nt-quota-bar", "aria-label": "Blob 配额占用" }, [
          el(doc, "div", { class: `nt-quota-fill ${fillClass}`, style: `width:${usedPct}%` }),
        ]),
        el(doc, "p", { class: "nt-hint", text: "支持 .mp3 / .wav / .ogg / .webm / .m4a，单文件 ≤ 8 MiB，总配额 32 MiB；导入后可在「规则」页绑定到任意事件。" }),
      ];

      if (!state.blobs.supported) {
        blobChildren.push(
          el(doc, "div", { class: "nt-test-res is-error", text: "未检测到 storage:blob 能力，无法管理自定义音频。" }),
        );
      } else if (state.blobs.loading && state.blobs.items.length === 0) {
        blobChildren.push(el(doc, "p", { class: "nt-hint", text: "正在加载自定义音频库…" }));
      } else if (state.blobs.items.length === 0) {
        blobChildren.push(
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "暂未导入自定义音频" }),
            el(doc, "p", { text: "点击上方「导入本地音频」上传你喜欢的提示音文件，支持随时试听与删除。" }),
          ]),
        );
      } else {
        blobChildren.push(
          el(doc, "div", { class: "nt-list" }, state.blobs.items.map(item => {
            const label = displayBlobName(item.name);
            return el(doc, "div", { class: "nt-row" }, [
              el(doc, "div", { class: "nt-row-main" }, [
                el(doc, "span", { class: "nt-row-title", text: label }),
                el(doc, "span", {
                  class: "nt-row-sub",
                  text: `${item.contentType || "audio"} · ${formatBytes(item.size)}`,
                }),
              ]),
              el(doc, "div", { class: "nt-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  onClick: () => { void previewSound(`blob:${item.id}`); },
                }, [createSvg(doc, ICONS.play, 11), "试听"]),
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-danger is-xs",
                  onClick: () => { void deleteBlobAudio(item.id, label); },
                }, [createSvg(doc, ICONS.trash, 11), "删除"]),
              ]),
            ]);
          })),
        );
      }

      soundsPane.replaceChildren(
        volumeCard,
        builtinCard,
        el(doc, "div", { class: "nt-card" }, blobChildren),
      );
    }

    function renderLogsPane() {
      const head = el(doc, "div", { class: "nt-sec-head" }, [
        el(doc, "h3", { class: "nt-sec-title", text: `推送与播音审计日志（最近 ${AUDIT_LIMIT} 条）` }),
        el(doc, "button", {
          type: "button",
          class: "nt-btn is-ghost is-xs",
          disabled: state.auditLog.length === 0,
          text: "清空日志",
          onClick: () => { void clearAuditLog(); },
        }),
      ]);

      if (state.auditLog.length === 0) {
        logsPane.replaceChildren(
          head,
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "暂无推送与播音记录" }),
            el(doc, "p", { text: "发送测试推送或触发会话事件后，这里会记录时间、事件、脱敏目标渠道与执行结果。" }),
          ]),
        );
        return;
      }

      const rows = state.auditLog.map(item => {
        const statusClass = item.status === "ok"
          ? "is-ok"
          : (item.status === "skipped" ? "is-warn" : "is-danger");
        const statusText = item.status === "ok"
          ? "成功"
          : (item.status === "skipped" ? "已跳过" : "失败");
        const evLabel = item.event === "test"
          ? "测试推送"
          : (EVENT_TYPE_MAP[item.event]?.label || item.event);
        const kindLabel = item.kind === "sound"
          ? "播音"
          : (item.kind === "filter" ? "过滤" : "Webhook");
        return el(doc, "div", { class: "nt-audit-row" }, [
          el(doc, "div", { class: "nt-audit-top" }, [
            el(doc, "div", { class: "nt-audit-tags" }, [
              el(doc, "span", { class: `nt-pill ${statusClass}`, text: statusText }),
              el(doc, "span", { class: "nt-pill", text: kindLabel }),
              el(doc, "span", { class: "nt-pill is-accent", text: evLabel }),
            ]),
            el(doc, "span", { class: "nt-sec-sub", text: formatDateTime(item.at) }),
          ]),
          el(doc, "div", { class: "nt-audit-target", text: item.target }),
          item.detail ? el(doc, "div", { class: "nt-audit-detail", text: item.detail }) : null,
        ]);
      });

      logsPane.replaceChildren(head, el(doc, "div", { class: "nt-list" }, rows));
    }

    function sync() {
      if (renderedVersions.header !== state.versions.header) {
        renderedVersions.header = state.versions.header;
        renderHeader();
      }
      if (renderedVersions.notice !== state.versions.notice) {
        renderedVersions.notice = state.versions.notice;
        renderNotice();
      }
      if (renderedVersions.tabs !== state.versions.tabs) {
        renderedVersions.tabs = state.versions.tabs;
        renderTabs();
      }
      if (renderedVersions.channels !== state.versions.channels) {
        renderedVersions.channels = state.versions.channels;
        renderChannelsPane();
      }
      if (renderedVersions.rules !== state.versions.rules) {
        renderedVersions.rules = state.versions.rules;
        renderRulesPane();
      }
      if (renderedVersions.sounds !== state.versions.sounds) {
        renderedVersions.sounds = state.versions.sounds;
        renderSoundsPane();
      }
      if (renderedVersions.logs !== state.versions.logs) {
        renderedVersions.logs = state.versions.logs;
        renderLogsPane();
      }
    }

    let unmounted = false;
    const surfaceEntry = {
      sync,
      cleanup() {
        if (unmounted) return;
        unmounted = true;
        surfaces.delete(surfaceEntry);
        stopTheme();
        host.remove();
      },
    };
    surfaces.add(surfaceEntry);
    sync();

    return () => surfaceEntry.cleanup();
  }

  function openPanel(tab = null) {
    if (tab && ["channels", "rules", "sounds", "logs"].includes(tab)) {
      state.activeTab = tab;
      bump("tabs");
    }
    activePanelHandle?.open?.();
  }

  async function init() {
    await Promise.all([loadConfig(), loadAuditLog(), refreshBlobs()]);
    if (disposed) return;

    if (!backgroundMonitoring) return;

    if (ctx?.rightPanel?.mount) {
      activePanelHandle = ctx.rightPanel.mount({
        title: "Webhook 推送",
        render: element => renderSurface(element, { surface: "right-panel" }),
      });
    }

    if (ctx?.entry?.add) {
      entryHandle = ctx.entry.add({
        id: "notifier-panel",
        title: "Webhook 推送",
        icon: BELL_ICON_PATH,
        open: () => openPanel("channels"),
      });
    }

    if (ctx?.commands?.register) {
      try {
        await ctx.commands.register(COMMAND_OPEN, {
          title: "打开 Webhook 推送与提示音设置",
          run: () => {
            openPanel("channels");
            return { opened: Boolean(activePanelHandle) };
          },
        });
        registeredCommands.push(COMMAND_OPEN);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
      }

      try {
        await ctx.commands.register(COMMAND_TEST, {
          title: "发送测试 Webhook 推送",
          run: () => testAllEnabledChannels(),
        });
        registeredCommands.push(COMMAND_TEST);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_TEST} 失败：${errorText(err)}`);
      }
    }

    syncActiveSessionSubscription(getActiveSessionId(ctx));
    globalThis.addEventListener?.("ekd:active-session", onActiveSessionWindowEvent);

    subscriptions.push(safeSubscribe(ctx, "activity", handleActivityEvent));
    subscriptions.push(safeSubscribe(ctx, "recovery", handleRecoveryEvent));
    void pollSessionsMetadata();
    void refreshVaultStatus();
    statusTimer = setInterval(() => {
      const dndActive = state.config.filters.dndEnabled
        && isWithinDndWindow(new Date(), state.config.filters.dndStart, state.config.filters.dndEnd);
      if (dndActive !== lastDndActive) {
        lastDndActive = dndActive;
        bump("header", "rules");
      }
      void pollSessionsMetadata();
      void refreshVaultStatus();
    }, STATUS_POLL_MS);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (getLiveController() === controller) setLiveController(null);
    clearTimeout(noticeTimer);
    clearInterval(statusTimer);
    audioPlayer.dispose();
    globalThis.removeEventListener?.("ekd:active-session", onActiveSessionWindowEvent);
    for (const handle of [...subscriptions, activeSessionSub, entryHandle, activePanelHandle]) {
      try { handle?.dispose?.(); } catch {}
    }
    for (const surface of [...surfaces]) {
      try { surface.cleanup(); } catch {}
    }
    surfaces.clear();
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
  }

  const controller = {
    init,
    dispose,
    renderSurface,
    openPanel,
    testAllEnabledChannels,
  };
  return controller;
}

export async function activate(ctx) {
  const existing = getLiveController();
  if (existing) {
    try { existing.dispose(); } catch {}
    setLiveController(null);
  }
  const controller = createNotifierController(ctx, { backgroundMonitoring: true });
  setLiveController(controller);
  await controller.init();
  ctx?.onDispose?.(() => controller.dispose());
  return {
    status: "active",
    dispose: () => controller.dispose(),
  };
}

export async function renderSettings(ctx, element) {
  const current = getLiveController();
  if (current) {
    return current.renderSurface(element, { surface: "settings" });
  }
  const standalone = createNotifierController(ctx, { backgroundMonitoring: false });
  await standalone.init();
  const unmount = standalone.renderSurface(element, { surface: "settings" });
  return () => {
    try { unmount(); } catch {}
    standalone.dispose();
  };
}
