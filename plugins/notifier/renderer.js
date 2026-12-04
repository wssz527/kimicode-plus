export const PLUGIN_ID = "kimicode-plus.notifier";
export const COMMAND_OPEN = "kimicode-plus.notifier.open";
export const COMMAND_TEST = "kimicode-plus.notifier.test";

export const BELL_ICON_PATH =
  "M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0";

const STORAGE_CONFIG_KEY = "notifier.config";
const STORAGE_AUDIT_KEY = "notifier.auditLog";
const STORAGE_DEDUP_KEY = "notifier_dedup_v1";
const STORAGE_DEDUP_ARCHIVE_KEY = "notifier.dedupArchive";
const STORAGE_DEDUP_ARCHIVE_KEY_2 = "notifier.dedupArchive2";
const STORAGE_COMPENSATED_ALLOWANCES_KEY = "notifier.compensatedAllowances";
const STORAGE_COMPENSATED_ALLOWANCES_KEY_2 = "notifier.compensatedAllowances2";
const STORAGE_LEASE_KEY = "notifier_consumer_lease_v1";
const STORAGE_PENDING_RETRY_KEY = "notifier.pendingRetry";
const STORAGE_WATERMARK_KEY = "notifier.consumerWatermark";

export const AUDIT_LIMIT = 30;
export const MAX_BLOB_FILE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_BLOB_QUOTA_BYTES = 32 * 1024 * 1024;
export const DEDUP_MAX_ENTRIES = 200;
const DEDUP_ARCHIVE_MAX_ENTRIES = 2000;
const DEDUP_ARCHIVE_SHARD_ENTRIES = 1000;
const DEDUP_FP_WIDTH = 14;
const DEDUP_TS_WIDTH = 9;
const DEDUP_RECORD_WIDTH = DEDUP_FP_WIDTH + DEDUP_TS_WIDTH;
export const LEASE_TTL_MS = 15000;
export const LEASE_HEARTBEAT_MS = 5000;
export const EVENT_REPLAY_GRACE_MS = 2000;
const PENDING_CHANNEL_RETRY_MAX_MS = 5 * 60 * 1000;

const RECOVERY_POLL_MS = 15000;
const AUDIO_CLEANUP_SAFETY_MS = 120000;
const AUDIO_PLAY_START_TIMEOUT_MS = 2500;
const BLOB_NAME_PREFIX = "sounds/";

const UNHEARD_COMPENSATION_STORAGE_KEY = "ekdp.notifier.unheardCompensation.v1";
const UNHEARD_COMPENSATION_TTL_MS = PENDING_CHANNEL_RETRY_MAX_MS;
const unheardCompensationMemory = new Map();
const unheardCompensationListeners = new Set();

function notifyUnheardCompensationListeners() {
  for (const fn of [...unheardCompensationListeners]) {
    try { fn(); } catch {}
  }
}

function readUnheardCompensationStore() {
  const now = Date.now();
  const merged = new Map();
  try {
    const raw = globalThis.sessionStorage?.getItem?.(UNHEARD_COMPENSATION_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.recordTs === "number" && typeof v.expiresAt === "number" && v.expiresAt > now) {
            merged.set(k, { recordTs: v.recordTs, expiresAt: v.expiresAt });
          }
        }
      }
    }
  } catch {}
  for (const [k, v] of unheardCompensationMemory.entries()) {
    if (v && typeof v.recordTs === "number" && typeof v.expiresAt === "number" && v.expiresAt > now) {
      merged.set(k, v);
    } else {
      unheardCompensationMemory.delete(k);
    }
  }
  return merged;
}

function writeUnheardCompensationStore(map) {
  unheardCompensationMemory.clear();
  const obj = {};
  for (const [k, v] of map.entries()) {
    unheardCompensationMemory.set(k, v);
    obj[k] = v;
  }
  try {
    if (map.size === 0) {
      globalThis.sessionStorage?.removeItem?.(UNHEARD_COMPENSATION_STORAGE_KEY);
    } else {
      globalThis.sessionStorage?.setItem?.(UNHEARD_COMPENSATION_STORAGE_KEY, JSON.stringify(obj));
    }
  } catch {}
}

function recordUnheardSoundCompensation(eventKey, recordTs) {
  if (!eventKey || typeof recordTs !== "number" || recordTs <= 0) return;
  const store = readUnheardCompensationStore();
  store.set(eventKey, { recordTs, expiresAt: Date.now() + UNHEARD_COMPENSATION_TTL_MS });
  writeUnheardCompensationStore(store);
  notifyUnheardCompensationListeners();
}

function hasUnheardSoundCompensation(eventKey, ledgerTs) {
  if (!eventKey || typeof ledgerTs !== "number") return false;
  const store = readUnheardCompensationStore();
  const entry = store.get(eventKey);
  return Boolean(entry && entry.recordTs === ledgerTs);
}

function consumeUnheardSoundCompensation(eventKey) {
  if (!eventKey) return;
  const store = readUnheardCompensationStore();
  if (store.delete(eventKey)) {
    writeUnheardCompensationStore(store);
  }
}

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

export function channelHasPlaintextSecrets(raw) {
  if (!raw || typeof raw !== "object") return false;
  return Boolean(
    (typeof raw.url === "string" && raw.url.trim())
    || (typeof raw.secret === "string" && raw.secret.trim())
    || (typeof raw.botToken === "string" && raw.botToken.trim()),
  );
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

export function redactWebhookUrl(raw) {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const origin = `${parsed.protocol}//${parsed.host}`;

    const paramKeys = [
      "access_token", "sign", "token", "key", "secret",
      "webhook", "webhook_key", "device_key", "password",
    ];
    let queryToken = "";
    for (const key of paramKeys) {
      const val = parsed.searchParams.get(key);
      if (val && val.trim()) {
        queryToken = val.trim();
        break;
      }
    }
    if (!queryToken) {
      for (const [, val] of parsed.searchParams.entries()) {
        if (val && val.trim()) {
          queryToken = val.trim();
        }
      }
    }
    if (queryToken) {
      return `${origin}/${tailMask(queryToken)}`;
    }

    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 0) {
      return origin;
    }

    const tgSeg = segments.find(seg => /^bot\d+:.+$/i.test(seg));
    if (tgSeg) {
      return `${origin}/${tailMask(tgSeg.slice(3))}`;
    }

    if (/api\.day\.app$/i.test(parsed.hostname)
      || segments.some(seg => seg.length >= 16 && /^[A-Za-z0-9_-]+$/.test(seg))) {
      return origin;
    }

    const lastSeg = segments[segments.length - 1];
    return `${origin}/${tailMask(lastSeg)}`;
  } catch {
    return tailMask(trimmed);
  }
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

export function sanitizeErrorText(err, channel = null) {
  let msg = err instanceof Error ? err.message : String(err ?? "未知错误");
  msg = msg.replace(/\r?\n/g, " ").trim();
  if (channel && typeof channel === "object") {
    const secrets = [channel.url, channel.secret, channel.botToken].filter(
      s => typeof s === "string" && s.length >= 6,
    );
    for (const s of secrets) {
      msg = msg.split(s).join(s.startsWith("http") ? redactWebhookUrl(s) : "****");
    }
  }
  return redactText(msg);
}

// Client-side backstop redaction for any free text that lands in the audit log
// or on screen. The core already returns short redacted summaries, but nothing
// stops a provider echo, a transport error or a future field from carrying a
// bot-path token, a Bark device key or signed webhook URL — so every consumer
// passes through here before storage or render.
export function redactText(text) {
  let msg = String(text ?? "");
  msg = msg.replace(/https?:\/\/[^\s"'<>]+/gi, match => redactWebhookUrl(match));
  msg = msg.replace(/bot\d+:[A-Za-z0-9_-]{6,}/gi, match => `bot${tailMask(match.slice(3))}`);
  msg = msg.replace(
    /(access_token|sign|token|key|secret|webhook|password)=([^&\s]+)/gi,
    "$1=****",
  );
  return msg.length > 220 ? `${msg.slice(0, 217)}…` : msg;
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

export function parseWebhookResponse(channelType, response) {
  const status = Number(response?.status || 0);
  const rawBody = typeof response?.body === "string" ? response.body.trim() : "";
  const httpOk = status >= 200 && status < 300;
  let parsed = null;
  let isJSON = false;
  if (rawBody.startsWith("{")) {
    try {
      const candidate = JSON.parse(rawBody);
      if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
        parsed = candidate;
        isJSON = true;
      }
    } catch {
      parsed = null;
    }
  }

  if (!httpOk) {
    const detail = isJSON
      ? (parsed.msg || parsed.errmsg || parsed.description || parsed.message || "")
      : "";
    const summary = detail || `HTTP ${status}`;
    return {
      ok: false,
      status,
      summary: stripHtmlTags(truncateText(summary, 140)),
    };
  }

  if (channelType === "custom") {
    return {
      ok: true,
      status,
      summary: "已送达",
    };
  }

  if (!isJSON) {
    return {
      ok: false,
      status,
      summary: stripHtmlTags(truncateText("响应不是有效 JSON（可能是 HTML 或空内容）", 140)),
    };
  }

  if (channelType === "feishu") {
    const code = parsed.code ?? parsed.StatusCode;
    if (!isBusinessCodeZero(code)) {
      const codeText = formatBusinessCode(code);
      return {
        ok: false,
        status,
        summary: stripHtmlTags(truncateText(`飞书返回错误 ${codeText}：${parsed.msg || parsed.StatusMessage || "未知原因"}`, 140)),
      };
    }
    return { ok: true, status, summary: stripHtmlTags(truncateText(String(parsed.msg || parsed.StatusMessage || "已接收"), 140)) };
  }
  if (channelType === "dingtalk") {
    if (!isBusinessCodeZero(parsed.errcode)) {
      return {
        ok: false,
        status,
        summary: stripHtmlTags(truncateText(`钉钉返回错误 ${formatBusinessCode(parsed.errcode)}：${parsed.errmsg || "未知原因"}`, 140)),
      };
    }
    return { ok: true, status, summary: stripHtmlTags(truncateText(String(parsed.errmsg || "ok"), 140)) };
  }
  if (channelType === "telegram") {
    if (parsed.ok !== true) {
      return {
        ok: false,
        status,
        summary: stripHtmlTags(truncateText(`Telegram 错误 ${formatBusinessCode(parsed.error_code)}：${parsed.description || "发送失败"}`, 140)),
      };
    }
    return { ok: true, status, summary: "消息已投递" };
  }
  if (channelType === "bark") {
    if (!isBusinessCodeZero(parsed.code, 200)) {
      return {
        ok: false,
        status,
        summary: stripHtmlTags(truncateText(`Bark 错误 ${formatBusinessCode(parsed.code)}：${parsed.message || "发送失败"}`, 140)),
      };
    }
    return { ok: true, status, summary: stripHtmlTags(truncateText(String(parsed.message || "success"), 140)) };
  }

  return {
    ok: false,
    status,
    summary: stripHtmlTags(truncateText("未知渠道类型，无法确认推送结果", 140)),
  };
}

function isBusinessCodeZero(value, expected = 0) {
  if (typeof value === "number") return Number.isFinite(value) && value === expected;
  if (typeof value === "string" && value.trim()) {
    const num = Number(value.trim());
    return Number.isFinite(num) && num === expected;
  }
  return false;
}

function formatBusinessCode(value) {
  if (value === undefined || value === null || value === "") return "缺失";
  if (typeof value === "number") return String(value);
  return String(value);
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
    for (const field of ["timestamp", "ts", "at", "endedAt", "ended_at", "detectedAt"]) {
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
  const activeAudios = new Set();
  const activeBlobUrls = new Set();
  const activeTimers = new Set();
  const activeCommittedPlays = new Set();
  let disposed = false;
  let abortPendingPrepares = false;
  let resolveDisposeAbort = null;
  const disposeAbortPromise = new Promise(resolve => {
    resolveDisposeAbort = resolve;
  });

  function beginDispose() {
    abortPendingPrepares = true;
    if (resolveDisposeAbort) {
      const fn = resolveDisposeAbort;
      resolveDisposeAbort = null;
      fn();
    }
  }

  function trackCommittedPlay(promise) {
    activeCommittedPlays.add(promise);
    promise.finally(() => {
      activeCommittedPlays.delete(promise);
    });
    return promise;
  }

  function hasActiveCommittedPlays() {
    return activeCommittedPlays.size > 0;
  }

  async function waitForCommittedPlays() {
    while (activeCommittedPlays.size > 0) {
      await Promise.allSettled(Array.from(activeCommittedPlays));
    }
  }

  function ensureAudioContext() {
    if (disposed) throw new Error("插件已停用");
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") {
      throw new Error("当前运行环境不支持 Web Audio API");
    }
    if (!audioCtx || audioCtx.state === "closed") {
      audioCtx = new Ctor();
    }
    return audioCtx;
  }

  function scheduleTimer(fn, ms) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      fn();
    }, ms);
    activeTimers.add(id);
    return id;
  }

  function stopBlobAudios() {
    for (const entry of [...activeAudios]) {
      entry.cleanup();
    }
  }

  async function prepareBuiltin(soundId, volumePct) {
    if (disposed || abortPendingPrepares || soundId === "none") return { ready: false, label: "静音", cancel() {} };
    const normVol = clampInt(volumePct, 0, 100, 70) / 100;
    if (normVol <= 0) return { ready: false, label: "音量为 0%", cancel() {} };

    const ac = ensureAudioContext();
    if (ac.state === "suspended" && typeof ac.resume === "function") {
      const resumeP = Promise.resolve(ac.resume());
      resumeP.catch(() => {});
      const outcome = await Promise.race([
        resumeP.then(() => "resumed", err => ({ err })),
        disposeAbortPromise.then(() => "aborted"),
      ]);
      if (outcome === "aborted" || disposed || abortPendingPrepares) {
        return { ready: false, label: "已停用", cancel() {} };
      }
      if (outcome && typeof outcome === "object" && "err" in outcome) {
        throw outcome.err;
      }
    }
    if (disposed || abortPendingPrepares) return { ready: false, label: "已停用", cancel() {} };

    const label = soundId === "builtin:soft-chord"
      ? (BUILTIN_SOUND_MAP[soundId]?.label || "柔和和弦")
      : soundId === "builtin:alert-double"
        ? (BUILTIN_SOUND_MAP[soundId]?.label || "双音警示")
        : BUILTIN_SOUND_MAP["builtin:chime"].label;

    return {
      ready: true,
      label,
      cancel() {},
      async play({ trackDrain = false } = {}) {
        if (disposed) return { played: false, label: "已停用" };
        const liveAc = ac && ac.state !== "closed" ? ac : ensureAudioContext();
        const master = liveAc.createGain();
        const peak = 0.34 * normVol;
        master.gain.setValueAtTime(1, liveAc.currentTime);
        master.connect(liveAc.destination);

        const now = liveAc.currentTime;
        let maxRelEndSec = 0;
        let lastOsc = null;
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
          const relEnd = start + duration + 0.02;
          osc.start(now + start);
          osc.stop(now + relEnd);
          if (relEnd >= maxRelEndSec) {
            maxRelEndSec = relEnd;
            lastOsc = osc;
          }
        };

        if (soundId === "builtin:soft-chord") {
          const notes = [349.23, 440.0, 523.25, 659.25];
          notes.forEach((freq, idx) => {
            scheduleTone({
              freq,
              start: idx * 0.055,
              duration: 0.72,
              type: "sine",
              gainScale: 0.52,
              attack: 0.03,
            });
          });
        } else if (soundId === "builtin:alert-double") {
          scheduleTone({ freq: 880.0, start: 0.0, duration: 0.14, type: "triangle", gainScale: 0.85 });
          scheduleTone({ freq: 1174.66, start: 0.11, duration: 0.16, type: "sine", gainScale: 0.9 });
          scheduleTone({ freq: 880.0, start: 0.32, duration: 0.14, type: "triangle", gainScale: 0.85 });
          scheduleTone({ freq: 1174.66, start: 0.43, duration: 0.22, type: "sine", gainScale: 0.95 });
        } else {
          scheduleTone({ freq: 1046.5, start: 0.0, duration: 0.34, type: "sine", gainScale: 0.85 });
          scheduleTone({ freq: 2093.0, start: 0.0, duration: 0.18, type: "triangle", gainScale: 0.22 });
          scheduleTone({ freq: 1318.51, start: 0.14, duration: 0.44, type: "sine", gainScale: 0.9 });
        }

        if (trackDrain && maxRelEndSec > 0) {
          const waitMs = Math.min(Math.max(50, Math.ceil(maxRelEndSec * 1000) + 20), 2000);
          trackCommittedPlay(new Promise(resolve => {
            let done = false;
            let timerId = null;
            const finish = () => {
              if (done) return;
              done = true;
              if (timerId !== null) {
                clearTimeout(timerId);
                activeTimers.delete(timerId);
                timerId = null;
              }
              resolve();
            };
            timerId = scheduleTimer(finish, waitMs);
            if (lastOsc) {
              try {
                if (typeof lastOsc.addEventListener === "function") {
                  lastOsc.addEventListener("ended", finish, { once: true });
                } else {
                  const prevOnEnded = lastOsc.onended;
                  lastOsc.onended = (...args) => {
                    try { prevOnEnded?.(...args); } catch {}
                    finish();
                  };
                }
              } catch {}
            }
          }));
        }

        return { played: true, label };
      },
    };
  }

  async function playBuiltin(soundId, volumePct, opts = {}) {
    const prep = await prepareBuiltin(soundId, volumePct);
    if (!prep.ready) return { played: false, label: prep.label };
    return prep.play(opts);
  }

  async function prepareBlob(blobId, volumePct, { replaceExisting = false } = {}) {
    if (disposed || abortPendingPrepares) return { ready: false, label: "已停用", cancel() {} };
    if (!ctx?.storage?.blobs?.get) {
      throw new Error("未授予 storage:blob 能力，无法读取自定义音频");
    }
    const normVol = clampInt(volumePct, 0, 100, 70) / 100;
    if (normVol <= 0) return { ready: false, label: "音量为 0%", cancel() {} };

    const blobP = Promise.resolve(ctx.storage.blobs.get(blobId));
    blobP.catch(() => {});
    const blobOutcome = await Promise.race([
      blobP.then(data => ({ ok: true, data }), err => ({ ok: false, err })),
      disposeAbortPromise.then(() => ({ aborted: true })),
    ]);
    if (blobOutcome.aborted || disposed || abortPendingPrepares) {
      return { ready: false, label: "已停用", cancel() {} };
    }
    if (!blobOutcome.ok) {
      throw blobOutcome.err;
    }
    const blobData = blobOutcome.data;
    if (!blobData || typeof blobData.dataBase64 !== "string") {
      throw new Error("未找到对应的自定义音频文件");
    }
    if (typeof Blob !== "function" || typeof URL?.createObjectURL !== "function" || typeof Audio !== "function") {
      throw new Error("当前运行环境不支持 Blob 音频播放");
    }

    const bytes = base64ToBytes(blobData.dataBase64);
    const mimeType = blobData.contentType || "audio/mpeg";
    const createMediaSlot = () => {
      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      activeBlobUrls.add(objectUrl);
      const audio = new Audio(objectUrl);
      audio.volume = normVol;
      let cleaned = false;
      let safetyTimer = null;
      let onCleanup = null;
      const entry = {
        cleanup() {
          if (cleaned) return;
          cleaned = true;
          if (safetyTimer !== null) {
            clearTimeout(safetyTimer);
            activeTimers.delete(safetyTimer);
            safetyTimer = null;
          }
          activeAudios.delete(entry);
          try {
            audio.pause();
            audio.removeAttribute?.("src");
            audio.src = "";
          } catch {
            // ignore media cleanup error
          }
          if (activeBlobUrls.has(objectUrl)) {
            activeBlobUrls.delete(objectUrl);
            try { URL.revokeObjectURL(objectUrl); } catch {}
          }
          const cb = onCleanup;
          onCleanup = null;
          try { cb?.(); } catch {}
        },
      };
      return {
        audio,
        entry,
        isCleaned: () => cleaned,
        setOnCleanup: fn => { onCleanup = fn; },
        armSafetyTimer: fn => { safetyTimer = scheduleTimer(fn, AUDIO_CLEANUP_SAFETY_MS); },
        cleanup: () => entry.cleanup(),
      };
    };

    const primarySlot = createMediaSlot();
    const label = displayBlobName(blobData.name) || blobId;

    const trackSlotDrain = (slot, completionPromise, isEndedSettled, trackDrain) => {
      if (!trackDrain || slot.isCleaned() || isEndedSettled() || slot.audio.ended) return;
      const drainCapMs = Number.isFinite(slot.audio.duration) && slot.audio.duration > 0
        ? Math.min(Math.max(200, Math.ceil(slot.audio.duration * 1000) + 500), AUDIO_CLEANUP_SAFETY_MS)
        : Math.min(15000, AUDIO_CLEANUP_SAFETY_MS);
      trackCommittedPlay(new Promise(resolve => {
        let done = false;
        let waitTimerId = null;
        const finishWait = () => {
          if (done) return;
          done = true;
          if (waitTimerId !== null) {
            clearTimeout(waitTimerId);
            activeTimers.delete(waitTimerId);
            waitTimerId = null;
          }
          resolve();
        };
        waitTimerId = scheduleTimer(finishWait, drainCapMs);
        completionPromise.then(finishWait);
      }));
    };

    const startFreshUnmutedPlayback = async trackDrain => {
      const freshSlot = createMediaSlot();
      try { freshSlot.audio.muted = false; } catch {}
      activeAudios.add(freshSlot.entry);
      let settleFresh = null;
      let freshEnded = false;
      const freshCompletion = new Promise(resolve => {
        settleFresh = () => {
          if (freshEnded) return;
          freshEnded = true;
          resolve();
        };
      });
      freshSlot.setOnCleanup(settleFresh);
      const finishFresh = () => freshSlot.cleanup();
      freshSlot.audio.addEventListener("ended", finishFresh, { once: true });
      freshSlot.audio.addEventListener("error", finishFresh, { once: true });
      freshSlot.armSafetyTimer(finishFresh);
      try {
        const replayPromise = freshSlot.audio.play();
        if (replayPromise && typeof replayPromise.then === "function") {
          const rp = Promise.resolve(replayPromise);
          rp.catch(() => {});
          let replayTimerId = null;
          const replayOutcome = await Promise.race([
            rp.then(() => ({ status: "ok" }), err => ({ status: "err", err })),
            new Promise(resolve => {
              replayTimerId = scheduleTimer(() => resolve({ status: "timeout" }), AUDIO_PLAY_START_TIMEOUT_MS);
            }),
          ]);
          if (replayTimerId !== null) {
            clearTimeout(replayTimerId);
            activeTimers.delete(replayTimerId);
          }
          if (replayOutcome.status === "timeout") {
            finishFresh();
            const timeoutErr = new Error("音频启动播放超时");
            timeoutErr.code = "PLAY_START_TIMEOUT";
            timeoutErr.unheardDuringDispose = true;
            throw timeoutErr;
          }
          if (replayOutcome.status === "err") {
            const replayErr = replayOutcome.err instanceof Error ? replayOutcome.err : new Error(String(replayOutcome.err || "音频播放失败"));
            replayErr.unheardDuringDispose = true;
            throw replayErr;
          }
        }
      } catch (err) {
        finishFresh();
        throw err;
      }
      trackSlotDrain(freshSlot, freshCompletion, () => freshEnded, trackDrain);
      return { played: true, label };
    };

    return {
      ready: true,
      label,
      cancel() {
        primarySlot.cleanup();
      },
      async play({ trackDrain = false, cancelOnDispose = true, onDisposeRollback = null } = {}) {
        if (disposed || primarySlot.isCleaned()) {
          primarySlot.cleanup();
          return { played: false, label: "已停用" };
        }
        if (cancelOnDispose && abortPendingPrepares) {
          if (typeof onDisposeRollback === "function") {
            const rolledBack = await onDisposeRollback();
            if (rolledBack) {
              primarySlot.cleanup();
              return { played: false, abortedOnDispose: true, rolledBackOnDispose: true, label: "已停用" };
            }
            cancelOnDispose = false;
          } else {
            primarySlot.cleanup();
            return { played: false, abortedOnDispose: true, label: "已停用" };
          }
        }
        if (replaceExisting) {
          stopBlobAudios();
        }
        activeAudios.add(primarySlot.entry);
        let settleEnded = null;
        let endedSettled = false;
        const completionPromise = new Promise(resolve => {
          settleEnded = () => {
            if (endedSettled) return;
            endedSettled = true;
            resolve();
          };
        });
        primarySlot.setOnCleanup(settleEnded);
        const finishAndCleanup = () => {
          primarySlot.cleanup();
        };
        primarySlot.audio.addEventListener("ended", finishAndCleanup, { once: true });
        primarySlot.audio.addEventListener("error", finishAndCleanup, { once: true });
        primarySlot.armSafetyTimer(finishAndCleanup);
        try {
          const playPromise = primarySlot.audio.play();
          if (playPromise && typeof playPromise.then === "function") {
            const p = Promise.resolve(playPromise);
            p.catch(() => {});
            let playResolved = false;
            const playOutcomeP = p.then(
              () => {
                playResolved = true;
                return { status: "ok" };
              },
              err => ({ status: "err", err }),
            );
            let outcome;
            if (cancelOnDispose) {
              outcome = await Promise.race([
                playOutcomeP,
                disposeAbortPromise.then(() => ({ status: "aborted" })),
              ]);
              if (outcome.status === "aborted") {
                if (typeof onDisposeRollback === "function") {
                  const prevMuted = primarySlot.audio.muted;
                  try { primarySlot.audio.muted = true; } catch {}
                  const rolledBack = await onDisposeRollback();
                  if (rolledBack) {
                    finishAndCleanup();
                    return { played: false, abortedOnDispose: true, rolledBackOnDispose: true, label: "已停用" };
                  }
                  // Rollback refused (401). If the audio already started or ended while muted,
                  // replay once unmuted from in-memory bytes so the user hears the committed alert.
                  if (playResolved || primarySlot.isCleaned() || endedSettled || primarySlot.audio.ended) {
                    finishAndCleanup();
                    return startFreshUnmutedPlayback(trackDrain);
                  }
                  try { primarySlot.audio.muted = Boolean(prevMuted); } catch {}
                  let startTimerId = null;
                  outcome = await Promise.race([
                    playOutcomeP,
                    new Promise(resolve => {
                      startTimerId = scheduleTimer(() => resolve({ status: "timeout" }), AUDIO_PLAY_START_TIMEOUT_MS);
                    }),
                  ]);
                  if (startTimerId !== null) {
                    clearTimeout(startTimerId);
                    activeTimers.delete(startTimerId);
                  }
                } else {
                  finishAndCleanup();
                  return { played: false, abortedOnDispose: true, label: "已停用" };
                }
              }
            } else {
              let startTimerId = null;
              outcome = await Promise.race([
                playOutcomeP,
                new Promise(resolve => {
                  startTimerId = scheduleTimer(() => resolve({ status: "timeout" }), AUDIO_PLAY_START_TIMEOUT_MS);
                }),
              ]);
              if (startTimerId !== null) {
                clearTimeout(startTimerId);
                activeTimers.delete(startTimerId);
              }
            }
            if (outcome.status === "timeout") {
              finishAndCleanup();
              const timeoutErr = new Error("音频启动播放超时");
              timeoutErr.code = "PLAY_START_TIMEOUT";
              timeoutErr.unheardDuringDispose = true;
              throw timeoutErr;
            }
            if (outcome.status === "err") {
              if (!cancelOnDispose || abortPendingPrepares) {
                const playErr = outcome.err instanceof Error ? outcome.err : new Error(String(outcome.err || "音频播放失败"));
                playErr.unheardDuringDispose = true;
                throw playErr;
              }
              throw outcome.err;
            }
          }
        } catch (err) {
          finishAndCleanup();
          throw err;
        }
        trackSlotDrain(primarySlot, completionPromise, () => endedSettled, trackDrain);
        return { played: true, label };
      },
    };
  }

  async function playBlob(blobId, volumePct, opts = {}) {
    const prep = await prepareBlob(blobId, volumePct, opts);
    if (!prep.ready) return { played: false, label: prep.label };
    return prep.play(opts);
  }

  async function prepare(soundId, volumePct, opts = {}) {
    if (!soundId || soundId === "none") {
      return { ready: false, label: "静音", cancel() {} };
    }
    if (soundId.startsWith("blob:")) {
      return prepareBlob(soundId.slice(5), volumePct, opts);
    }
    return prepareBuiltin(soundId, volumePct);
  }

  async function play(soundId, volumePct, opts = {}) {
    if (!soundId || soundId === "none") {
      return { played: false, label: "静音" };
    }
    if (soundId.startsWith("blob:")) {
      return playBlob(soundId.slice(5), volumePct, opts);
    }
    return playBuiltin(soundId, volumePct, opts);
  }

  function dispose() {
    beginDispose();
    if (disposed) return;
    disposed = true;
    stopBlobAudios();
    for (const id of [...activeTimers]) {
      clearTimeout(id);
    }
    activeTimers.clear();
    for (const url of [...activeBlobUrls]) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    activeBlobUrls.clear();
    if (audioCtx) {
      const ac = audioCtx;
      audioCtx = null;
      try {
        void ac.close?.()?.catch?.(() => {});
      } catch {
        // ignore close error
      }
    }
  }

  return { prepare, play, stopBlobAudios, hasActiveCommittedPlays, waitForCommittedPlays, beginDispose, dispose };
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

function createNotifierController(ctx, { backgroundMonitoring = true } = {}) {
  let disposed = false;
  let noticeTimer = null;
  let recoveryPollTimer = null;
  let leaseHeartbeatTimer = null;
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
  const seenInteractions = new Set();
  const seenEndedTurns = new Set();
  const inMemorySeenCleaners = new Map();
  const sessionTitleCache = new Map();

  function rememberSeenCleaner(eventKey, fn) {
    if (!eventKey || typeof fn !== "function") return;
    if (inMemorySeenCleaners.has(eventKey)) inMemorySeenCleaners.delete(eventKey);
    inMemorySeenCleaners.set(eventKey, fn);
    while (inMemorySeenCleaners.size > 256) {
      const oldest = inMemorySeenCleaners.keys().next().value;
      if (oldest === undefined) break;
      inMemorySeenCleaners.delete(oldest);
    }
  }

  function clearInMemorySeenForRetry(eventKey) {
    if (!eventKey) return;
    const cleaner = inMemorySeenCleaners.get(eventKey);
    if (cleaner) {
      inMemorySeenCleaners.delete(eventKey);
      try { cleaner(); } catch {}
    }
    if (eventKey.startsWith("approval:")) {
      const firstColon = eventKey.indexOf(":");
      const secondColon = eventKey.indexOf(":", firstColon + 1);
      if (secondColon > firstColon) {
        const iid = eventKey.slice(secondColon + 1);
        if (iid) seenInteractions.delete(iid);
      }
    } else if (eventKey.startsWith("turn:")) {
      const parts = eventKey.split(":");
      if (parts.length >= 3 && parts[1] && parts[2]) {
        seenEndedTurns.delete(`${parts[1]}:${parts[2]}`);
      }
    }
  }

  function clearInMemoryDedupForCompensatedKey(eventKey) {
    if (!eventKey) return;
    clearInMemorySeenForRetry(eventKey);
    if (eventKey.startsWith("approval:")) {
      const firstColon = eventKey.indexOf(":");
      const secondColon = eventKey.indexOf(":", firstColon + 1);
      if (secondColon > firstColon) {
        const sid = eventKey.slice(firstColon + 1, secondColon);
        cooldownMap.delete(`${sid || "global"}::approval_needed`);
      }
    } else if (eventKey.startsWith("turn:")) {
      const parts = eventKey.split(":");
      if (parts.length >= 3) {
        const sid = parts[1];
        cooldownMap.delete(`${sid || "global"}::turn_completed`);
        cooldownMap.delete(`${sid || "global"}::turn_error`);
        cooldownMap.delete(`${sid || "global"}::quota_recovered`);
      }
    } else if (eventKey.startsWith("recovery:")) {
      const lastColon = eventKey.lastIndexOf(":");
      const sid = lastColon >= 0 ? eventKey.slice(lastColon + 1) : "";
      cooldownMap.delete(`${sid || "global"}::quota_recovered`);
    }
  }
  const quotaBlockedSessions = new Map();
  const quotaBlockedEpoch = new Map();
  function bumpQuotaSessionEpoch(sessionId) {
    if (!sessionId) return 0;
    const next = (quotaBlockedEpoch.get(sessionId) || 0) + 1;
    quotaBlockedEpoch.set(sessionId, next);
    if (quotaBlockedEpoch.size > 240) {
      const oldest = quotaBlockedEpoch.keys().next().value;
      if (oldest !== undefined) quotaBlockedEpoch.delete(oldest);
    }
    return next;
  }
  function markSessionQuotaBlocked(sessionId, ts = Date.now()) {
    if (!sessionId) return;
    const epoch = bumpQuotaSessionEpoch(sessionId);
    quotaBlockedSessions.set(sessionId, { at: ts, epoch });
  }
  function clearSessionQuotaBlocked(sessionId) {
    if (!sessionId) return { prev: undefined, clearedEpoch: 0 };
    const prev = quotaBlockedSessions.get(sessionId);
    const clearedEpoch = bumpQuotaSessionEpoch(sessionId);
    quotaBlockedSessions.delete(sessionId);
    return { prev, clearedEpoch };
  }
  function restoreSessionQuotaBlockedIfCurrent(sessionId, prev, clearedEpoch) {
    if (!sessionId || !prev || !clearedEpoch) return;
    if (quotaBlockedEpoch.get(sessionId) !== clearedEpoch) return;
    if (quotaBlockedSessions.has(sessionId)) return;
    quotaBlockedSessions.set(sessionId, prev);
  }
  const recentRecoveryDispatches = new Map();
  const instanceId = `nt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const activatedAtMs = Date.now();
  let dedupLedger = { keys: {}, lastSeq: 0, evictedCutoffTs: 0 };
  let compensatedAllowances = {};
  let legacyAllowancesNeedMigration = false;
  let allowanceShard2Persisted = false;
  let dedupLedgerHydrated = !ctx?.storage?.get;
  let archiveShard1Hydrated = !ctx?.storage?.get;
  let archiveShard2Hydrated = !ctx?.storage?.get;
  let allowanceShard1Hydrated = !ctx?.storage?.get;
  let allowanceShard2Hydrated = !ctx?.storage?.get;
  let pendingRetriesHydrated = !ctx?.storage?.get;
  let pendingRetriesHydrateInFlight = null;
  const pendingRecoveryRehydrating = new Set();
  const persistedAllowanceShard1Keys = new Map();
  const persistedAllowanceShard2Keys = new Map();
  const persistedLegacyAllowanceKeys = new Map();
  const consumedAllowancesThisSession = new Set();
  const reconciledDeletedKeysThisSession = new Set();
  const droppedPendingRetriesThisSession = new Set();
  let allowancePersistChain = Promise.resolve();
  const COMPENSATED_ALLOWANCES_SAFE_BYTES = 30 * 1024;

  function pruneCompensatedAllowancesObject(rawMap, nowMs = Date.now()) {
    if (!rawMap || typeof rawMap !== "object") return {};
    const out = {};
    for (const [k, exp] of Object.entries(rawMap)) {
      if (typeof exp === "number" && Number.isFinite(exp) && exp > nowMs) {
        out[k] = exp;
      }
    }
    return out;
  }

  function buildCompensatedAllowancesShards(nowMs = Date.now()) {
    const live = pruneCompensatedAllowancesObject(compensatedAllowances, nowMs);
    const ENVELOPE_BYTES = utf8ByteLength('{"v":1,"entries":{}}');
    const shard1 = {};
    const shard2 = {};
    let bytes1 = ENVELOPE_BYTES;
    let bytes2 = ENVELOPE_BYTES;
    let count1 = 0;
    let count2 = 0;
    let allPersisted = true;

    const tryAdd = (target, key, exp) => {
      const pairBytes = utf8ByteLength(JSON.stringify(key)) + 1 + String(exp).length;
      if (target === 1) {
        const add1 = pairBytes + (count1 > 0 ? 1 : 0);
        if (bytes1 + add1 <= COMPENSATED_ALLOWANCES_SAFE_BYTES) {
          shard1[key] = exp;
          bytes1 += add1;
          count1 += 1;
          return true;
        }
        return false;
      }
      const add2 = pairBytes + (count2 > 0 ? 1 : 0);
      if (bytes2 + add2 <= COMPENSATED_ALLOWANCES_SAFE_BYTES) {
        shard2[key] = exp;
        bytes2 += add2;
        count2 += 1;
        return true;
      }
      return false;
    };

    // Stable shard pinning: keep keys already durable in shard 1 or shard 2 on
    // their existing shard first so adding a new entry never needlessly evicts
    // a persisted shard 1 entry toward shard 2.
    const pinned1 = [];
    const pinned2 = [];
    const fresh = [];
    for (const [k, exp] of Object.entries(live)) {
      if (persistedAllowanceShard1Keys.has(k)) {
        pinned1.push([k, exp]);
      } else if (persistedAllowanceShard2Keys.has(k)) {
        pinned2.push([k, exp]);
      } else {
        fresh.push([k, exp]);
      }
    }
    pinned1.sort((a, b) => b[1] - a[1]);
    pinned2.sort((a, b) => b[1] - a[1]);
    fresh.sort((a, b) => b[1] - a[1]);

    const overflow = [];
    for (const [k, exp] of pinned1) {
      if (!tryAdd(1, k, exp)) overflow.push([k, exp]);
    }
    for (const [k, exp] of pinned2) {
      if (!tryAdd(2, k, exp)) overflow.push([k, exp]);
    }
    for (const [k, exp] of fresh) {
      if (!tryAdd(1, k, exp) && !tryAdd(2, k, exp)) {
        allPersisted = false;
      }
    }
    for (const [k, exp] of overflow) {
      if (!tryAdd(1, k, exp) && !tryAdd(2, k, exp)) {
        allPersisted = false;
      }
    }

    return {
      shard1: { v: 1, entries: shard1 },
      shard2: { v: 1, entries: shard2 },
      hasShard2: count2 > 0,
      allPersisted,
    };
  }

  async function rehydrateUnhydratedAllowanceShards() {
    if (!ctx?.storage?.get) return;
    const nowMs = Date.now();
    if (!allowanceShard1Hydrated) {
      try {
        const saved1 = await ctx.storage.get(STORAGE_COMPENSATED_ALLOWANCES_KEY);
        const loaded1 = pruneCompensatedAllowancesObject(saved1?.entries, nowMs);
        persistedAllowanceShard1Keys.clear();
        for (const [k, exp] of Object.entries(loaded1)) {
          persistedAllowanceShard1Keys.set(k, exp);
          if (!consumedAllowancesThisSession.has(k)) {
            compensatedAllowances[k] = Math.max(compensatedAllowances[k] || 0, exp);
          }
        }
        allowanceShard1Hydrated = true;
      } catch {}
    }
    if (!allowanceShard2Hydrated) {
      try {
        const saved2 = await ctx.storage.get(STORAGE_COMPENSATED_ALLOWANCES_KEY_2);
        const loaded2 = pruneCompensatedAllowancesObject(saved2?.entries, nowMs);
        persistedAllowanceShard2Keys.clear();
        for (const [k, exp] of Object.entries(loaded2)) {
          persistedAllowanceShard2Keys.set(k, exp);
          if (!consumedAllowancesThisSession.has(k)) {
            compensatedAllowances[k] = Math.max(compensatedAllowances[k] || 0, exp);
          }
        }
        allowanceShard2Persisted = persistedAllowanceShard2Keys.size > 0;
        allowanceShard2Hydrated = true;
      } catch {}
    }
  }

  async function rehydrateDedupLedgerIfNeeded() {
    if (dedupLedgerHydrated || !ctx?.storage?.get) return true;
    try {
      const saved = await ctx.storage.get(STORAGE_DEDUP_KEY);
      if (dedupLedgerHydrated || disposed) return dedupLedgerHydrated;
      const nowMs = Date.now();
      persistedLegacyAllowanceKeys.clear();
      if (saved && typeof saved === "object") {
        if (saved.keys && typeof saved.keys === "object") {
          for (const [k, ts] of Object.entries(saved.keys)) {
            if (!reconciledDeletedKeysThisSession.has(k) && !Object.prototype.hasOwnProperty.call(dedupLedger.keys, k)) {
              dedupLedger.keys[k] = ts;
            }
          }
        }
        dedupLedger.lastSeq = Math.max(dedupLedger.lastSeq || 0, Number(saved.lastSeq) || 0);
        dedupLedger.evictedCutoffTs = Math.max(dedupLedger.evictedCutoffTs || 0, Number(saved.evictedCutoffTs) || 0);
        if (saved.compensatedAllowances && typeof saved.compensatedAllowances === "object") {
          const legacyLive = pruneCompensatedAllowancesObject(saved.compensatedAllowances, nowMs);
          if (Object.keys(saved.compensatedAllowances).length > 0) {
            legacyAllowancesNeedMigration = true;
          }
          for (const [k, exp] of Object.entries(legacyLive)) {
            persistedLegacyAllowanceKeys.set(k, exp);
            if (!consumedAllowancesThisSession.has(k)) {
              compensatedAllowances[k] = Math.max(compensatedAllowances[k] || 0, exp);
            }
          }
        }
      }
      dedupLedgerHydrated = true;
      return true;
    } catch {
      return false;
    }
  }

  async function ensureDedupStateHydratedForDispatch() {
    if (!ctx?.storage?.get) return true;
    const needLedger = !dedupLedgerHydrated;
    const needArchive = !archiveShard1Hydrated || !archiveShard2Hydrated;
    const needAllowances = !allowanceShard1Hydrated || !allowanceShard2Hydrated;
    if (!needLedger && !needArchive && !needAllowances) return true;
    await Promise.all([
      needLedger ? rehydrateDedupLedgerIfNeeded() : Promise.resolve(true),
      needArchive ? rehydrateArchiveShardsIfNeeded() : Promise.resolve(),
      needAllowances ? rehydrateUnhydratedAllowanceShards() : Promise.resolve(),
    ]);
    if (needLedger && dedupLedgerHydrated && !disposed && leaseHeld) {
      await reconcilePendingUnheardCompensations();
    }
    return dedupLedgerHydrated && archiveShard1Hydrated && archiveShard2Hydrated;
  }

  async function rehydrateArchiveShardsIfNeeded() {
    if (!ctx?.storage?.get) return;
    if (!archiveShard1Hydrated) {
      try {
        const saved1 = await ctx.storage.get(STORAGE_DEDUP_ARCHIVE_KEY);
        appendArchiveFromShard(saved1);
        archiveShard1Hydrated = true;
      } catch {}
    }
    if (!archiveShard2Hydrated) {
      try {
        const saved2 = await ctx.storage.get(STORAGE_DEDUP_ARCHIVE_KEY_2);
        archiveShard2Persisted = Boolean(typeof saved2?.packed === "string" && saved2.packed.length > 0);
        appendArchiveFromShard(saved2);
        archiveShard2Hydrated = true;
      } catch {}
    }
    while (dedupArchiveMap.size > DEDUP_ARCHIVE_MAX_ENTRIES) {
      const oldest = dedupArchiveMap.entries().next().value;
      if (!oldest) break;
      dedupArchiveMap.delete(oldest[0]);
    }
  }

  function persistCompensatedAllowancesNow() {
    if (!ctx?.storage?.set) return Promise.resolve({ ok: true, allPersisted: true });
    const writePromise = allowancePersistChain.then(async () => {
      try {
        if (!allowanceShard1Hydrated || !allowanceShard2Hydrated) {
          await rehydrateUnhydratedAllowanceShards();
        }
        const { shard1, shard2, hasShard2, allPersisted } = buildCompensatedAllowancesShards();
        const s1Keys = Object.keys(shard1.entries);
        const s2Keys = Object.keys(shard2.entries);
        const shard1Changed = s1Keys.length !== persistedAllowanceShard1Keys.size
          || s1Keys.some(k => persistedAllowanceShard1Keys.get(k) !== shard1.entries[k]);
        const shard2Changed = s2Keys.length !== persistedAllowanceShard2Keys.size
          || s2Keys.some(k => persistedAllowanceShard2Keys.get(k) !== shard2.entries[k]);
        const needWriteShard1 = shard1Changed || (s1Keys.length === 0 && persistedAllowanceShard1Keys.size > 0);
        const needWriteShard2 = (hasShard2 && shard2Changed) || (!hasShard2 && allowanceShard2Persisted);
        // If any key currently durable in shard 1 moved to shard 2, write shard 2
        // FIRST so a shard 2 write failure can never erase a persisted shard 1 key.
        const shard1MovesKeyToShard2 = [...persistedAllowanceShard1Keys.keys()].some(
          k => !Object.prototype.hasOwnProperty.call(shard1.entries, k)
            && Object.prototype.hasOwnProperty.call(shard2.entries, k),
        );
        const writeShard1 = async () => {
          if (!needWriteShard1) return;
          if (!allowanceShard1Hydrated) throw new Error("ALLOWANCE_SHARD1_UNHYDRATED");
          await ctx.storage.set(STORAGE_COMPENSATED_ALLOWANCES_KEY, shard1);
          persistedAllowanceShard1Keys.clear();
          for (const k of s1Keys) persistedAllowanceShard1Keys.set(k, shard1.entries[k]);
        };
        const writeShard2 = async () => {
          if (!needWriteShard2) return;
          if (!allowanceShard2Hydrated) throw new Error("ALLOWANCE_SHARD2_UNHYDRATED");
          await ctx.storage.set(STORAGE_COMPENSATED_ALLOWANCES_KEY_2, shard2);
          persistedAllowanceShard2Keys.clear();
          for (const k of s2Keys) persistedAllowanceShard2Keys.set(k, shard2.entries[k]);
          allowanceShard2Persisted = hasShard2;
        };
        if (shard1MovesKeyToShard2) {
          await writeShard2();
          await writeShard1();
        } else {
          await writeShard1();
          await writeShard2();
        }
        return { ok: true, allPersisted };
      } catch {
        return { ok: false, allPersisted: false };
      }
    });
    allowancePersistChain = writePromise.then(() => undefined, () => undefined);
    return writePromise;
  }

  async function ensureLegacyAllowancesMigratedBeforeLedgerWrite() {
    if (!legacyAllowancesNeedMigration || disposed) return;
    const live = pruneCompensatedAllowancesObject(compensatedAllowances);
    if (Object.keys(live).length === 0) {
      legacyAllowancesNeedMigration = false;
      return;
    }
    const res = await persistCompensatedAllowancesNow();
    if (res.ok && res.allPersisted) {
      legacyAllowancesNeedMigration = false;
    }
  }

  async function migrateLegacyCompensatedAllowancesIfNeeded() {
    if (!legacyAllowancesNeedMigration || disposed || !leaseHeld) return;
    const res = await persistCompensatedAllowancesNow();
    if (!res.ok || !res.allPersisted || disposed || !leaseHeld) return;
    legacyAllowancesNeedMigration = false;
    dedupStateVersion += 1;
    await persistDedupLedgerNow({ force: true });
  }

  function hasCompensatedReplayAllowance(eventKey, nowMs = Date.now()) {
    if (!eventKey) return false;
    if (!Object.prototype.hasOwnProperty.call(compensatedAllowances, eventKey)) return false;
    const exp = compensatedAllowances[eventKey];
    if (typeof exp === "number" && Number.isFinite(exp) && exp > nowMs) return true;
    delete compensatedAllowances[eventKey];
    return false;
  }

  function consumeCompensatedReplayAllowance(eventKey, persist = false) {
    if (!eventKey) return Promise.resolve(true);
    if (!Object.prototype.hasOwnProperty.call(compensatedAllowances, eventKey)) {
      return Promise.resolve(true);
    }
    const wasInLegacy = persistedLegacyAllowanceKeys.has(eventKey);
    delete compensatedAllowances[eventKey];
    consumedAllowancesThisSession.add(eventKey);
    if (persist) {
      const shardPromise = persistCompensatedAllowancesNow().then(res => {
        if (res.ok && res.allPersisted) {
          legacyAllowancesNeedMigration = false;
        }
        return res.ok;
      });
      if (wasInLegacy) {
        return Promise.all([shardPromise, persistDedupLedgerNow({ force: true })]).then(([sOk, lOk]) => sOk && lOk);
      }
      return shardPromise;
    }
    return Promise.resolve(true);
  }
  let consumerSinceTs = 0;
  let hasPersistedWatermark = false;
  let watermarkPersistChain = Promise.resolve();
  let leaseHeld = false;
  let vaultStatus = { unlocked: false, channels: {}, loaded: false };
  let lastDndActive = null;
  let recoveryBaselineReady = false;
  let recoveryWaitingMap = new Map();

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

  const pendingLegacyMigrations = new Set();
  let legacyMigrationInFlight = false;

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
      const res = await coreRequest("notify.channel.status", {});
      if (disposed) return;
      vaultStatus = {
        unlocked: Boolean(res?.unlocked),
        channels: res?.channels && typeof res.channels === "object" ? res.channels : {},
        loaded: true,
      };
    } catch (err) {
      if (!disposed) {
        vaultStatus = { unlocked: false, channels: {}, loaded: true };
        ctx.log?.("warn", `读取凭据库渠道状态失败：${sanitizeErrorText(err)}`);
      }
    }
    state.vaultUnlocked = vaultStatus.unlocked;
    state.vaultLoaded = vaultStatus.loaded;
    for (const ch of state.config.channels) {
      applyVaultSummary(ch);
    }
    bump("channels", "header");
    if (vaultStatus.unlocked && pendingLegacyMigrations.size > 0 && !legacyMigrationInFlight) {
      legacyMigrationInFlight = true;
      try {
        await migratePendingLegacyChannels();
      } finally {
        legacyMigrationInFlight = false;
      }
    }
  }

  function applyVaultSummary(channel) {
    const summary = vaultStatus.channels?.[channel.id];
    if (!summary || typeof summary !== "object") return;
    channel.hasUrl = Boolean(summary.hasUrl);
    channel.hasBotToken = Boolean(summary.hasBotToken);
    channel.hasSecret = Boolean(summary.hasSecret);
    if (typeof summary.host === "string" && summary.host) {
      channel.host = String(summary.host);
    }
    if (typeof summary.type === "string" && CHANNEL_TYPE_MAP[summary.type]) {
      channel.type = summary.type;
    }
  }

  function syncVaultSummariesFromStatus() {
    for (const ch of state.config.channels) {
      applyVaultSummary(ch);
    }
    bump("channels");
  }

  function isChannelWithPlaintext(channel) {
    return channelHasPlaintextSecrets(channel);
  }

  async function loadConfig() {
    if (!ctx?.storage?.get) return;
    let rawConfig = null;
    try {
      rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
      if (disposed) return;
    } catch (err) {
      ctx.log?.("warn", `读取通知配置失败：${sanitizeErrorText(err)}`);
    }
    state.config = normalizeConfig(rawConfig);
    state.filterDraft = { ...state.config.filters };
    bump("header", "tabs", "channels", "rules", "sounds");
    await migrateLegacyPlaintextChannels(
      Array.isArray(rawConfig?.channels) ? rawConfig.channels : [],
    );
  }

  // Legacy config versions stored webhook URLs / bot tokens / signing secrets in
  // plaintext KV. Migration reads the raw KV entries BEFORE normalization strips
  // the plaintext, pushes each credential into the encrypted vault via
  // notify.channel.save, and only clears a channel's plaintext once its save has
  // been confirmed. A locked vault or a failed save keeps that channel's
  // plaintext intact in KV and records the channel for an automatic retry once
  // refreshVaultStatus observes unlocked: true.
  async function migrateLegacyPlaintextChannels(rawChannels) {
    const legacy = Array.isArray(rawChannels) ? rawChannels : [];
    const dirty = legacy.filter(channelHasPlaintextSecrets);
    if (dirty.length === 0) return;
    let unlocked = false;
    try {
      const status = await coreRequest("notify.channel.status", {});
      if (disposed) return;
      unlocked = Boolean(status?.unlocked);
      vaultStatus = {
        unlocked,
        channels: status?.channels && typeof status.channels === "object" ? status.channels : {},
        loaded: true,
      };
      state.vaultUnlocked = unlocked;
      state.vaultLoaded = true;
    } catch (err) {
      ctx.log?.("warn", `读取凭据库渠道状态失败：${sanitizeErrorText(err)}`);
    }
    if (!unlocked) {
      for (const ch of dirty) {
        pendingLegacyMigrations.add(String(ch.id || ""));
        const inMemory = state.config.channels.find(item => item.id === ch.id);
        if (inMemory) {
          inMemory.hasUrl = Boolean(inMemory.hasUrl || ch.url);
          inMemory.hasBotToken = Boolean(inMemory.hasBotToken || ch.botToken);
          inMemory.hasSecret = Boolean(inMemory.hasSecret || ch.secret);
        }
      }
      setNotice(
        "warn",
        `检测到 ${dirty.length} 个渠道仍保存旧版明文凭据。解锁凭据库后将自动迁移到加密凭据库，迁移完成前不会清除这些明文。`,
        12000,
      );
      bump("channels", "header", "notice");
      return;
    }
    await migratePendingLegacyChannels(dirty);
  }

  async function migratePendingLegacyChannels(dirtyChannels) {
    let candidates = Array.isArray(dirtyChannels) && dirtyChannels.length > 0
      ? dirtyChannels
      : null;
    if (!candidates) {
      // Retry path: the in-memory channels are normalized copies with plaintext
      // stripped, so the raw KV entries are re-read as the credential source.
      if (!ctx?.storage?.get) return;
      try {
        const rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
        if (disposed) return;
        const rawChannels = Array.isArray(rawConfig?.channels) ? rawConfig.channels : [];
        candidates = rawChannels.filter(rawCh => rawCh
          && typeof rawCh === "object"
          && pendingLegacyMigrations.has(String(rawCh.id || "")));
      } catch {
        return;
      }
    }
    const dirty = candidates.filter(isChannelWithPlaintext);
    if (dirty.length === 0) {
      pendingLegacyMigrations.clear();
      return;
    }
    const migrated = [];
    const skipped = [];
    let saveErr = null;
    for (const ch of dirty) {
      try {
        const saveRes = await coreRequest("notify.channel.save", {
          channelId: ch.id,
          type: ch.type,
          url: typeof ch.url === "string" ? ch.url.trim() : "",
          botToken: typeof ch.botToken === "string" ? ch.botToken.trim() : "",
          secret: typeof ch.secret === "string" ? ch.secret.trim() : "",
        });
        if (disposed) return;
        const summary = saveRes?.channel && typeof saveRes.channel === "object" ? saveRes.channel : null;
        const inMemory = state.config.channels.find(item => item.id === ch.id);
        if (summary && inMemory) {
          inMemory.hasUrl = Boolean(summary.hasUrl);
          inMemory.hasBotToken = Boolean(summary.hasBotToken);
          inMemory.hasSecret = Boolean(summary.hasSecret);
          inMemory.host = typeof summary.host === "string" ? summary.host : inMemory.host;
        } else if (inMemory) {
          inMemory.hasUrl = true;
          inMemory.hasBotToken = Boolean(inMemory.hasBotToken || ch.botToken);
          inMemory.hasSecret = Boolean(inMemory.hasSecret || ch.secret);
        }
        migrated.push(ch.name || ch.id);
        pendingLegacyMigrations.delete(String(ch.id || ""));
      } catch (err) {
        saveErr = err;
        skipped.push(ch.name || ch.id);
        pendingLegacyMigrations.add(String(ch.id || ""));
      }
    }
    if (migrated.length > 0) {
      try {
        const status = await coreRequest("notify.channel.status", {});
        if (disposed) return;
        vaultStatus = {
          unlocked: Boolean(status?.unlocked),
          channels: status?.channels && typeof status.channels === "object" ? status.channels : {},
          loaded: true,
        };
        state.vaultUnlocked = vaultStatus.unlocked;
      } catch {
        // keep current summaries
      }
    }
    await persistConfigClearedLegacyPlaintext(dirty.filter(ch => !skipped.includes(ch.name || ch.id)));
    if (migrated.length > 0) {
      setNotice("ok", `已将 ${migrated.length} 个渠道的明文凭据迁移到加密凭据库，并从本地配置中清除明文。`, 8000);
    }
    if (skipped.length > 0) {
      setNotice("warn", `渠道「${skipped.join("」「")}」的凭据迁移失败，原凭据已保留，解锁凭据库后将自动重试。`, 10000);
    }
    if (saveErr) {
      ctx.log?.("warn", `迁移明文凭据时出错：${sanitizeErrorText(saveErr)}`);
    }
    bump("channels", "header", "notice");
  }

  // Rewrites the KV config with plaintext removed only from the given channels.
  // The raw legacy entries stay the source of truth for anything not migrated,
  // so a locked vault or a failed save can never erase an unmigrated secret.
  async function persistConfigClearedLegacyPlaintext(clearedChannels) {
    if (!ctx?.storage?.get || !ctx?.storage?.set) return;
    const clearedIds = new Set(clearedChannels.map(ch => String(ch.id || "")));
    if (clearedIds.size === 0) return;
    let rawConfig = null;
    try {
      rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
    } catch {
      return;
    }
    if (disposed || !rawConfig || typeof rawConfig !== "object") return;

    const rawChannels = Array.isArray(rawConfig.channels) ? rawConfig.channels : [];
    const nextChannels = rawChannels.map(rawCh => {
      if (!rawCh || typeof rawCh !== "object" || !clearedIds.has(String(rawCh.id || ""))) return rawCh;
      return stripChannelSecrets({
        ...rawCh,
        hasUrl: Boolean(rawCh.hasUrl ?? rawCh.url),
        hasBotToken: Boolean(rawCh.hasBotToken ?? rawCh.botToken),
        hasSecret: Boolean(rawCh.hasSecret ?? rawCh.secret),
      });
    });
    try {
      await ctx.storage.set(STORAGE_CONFIG_KEY, { ...rawConfig, channels: nextChannels });
    } catch {
      return;
    }
    for (const rawCh of rawChannels) {
      const inMemory = state.config.channels.find(item => item.id === rawCh?.id);
      if (!inMemory || !clearedIds.has(String(rawCh.id || ""))) continue;
      delete inMemory.url;
      delete inMemory.botToken;
      delete inMemory.secret;
      stripChannelSecrets(inMemory);
      applyVaultSummary(inMemory);
    }
  }

  async function persistConfig() {
    if (disposed || !ctx?.storage?.set) return;
    const channels = Array.isArray(state.config.channels) ? state.config.channels : [];
    const sanitizedChannels = channels.map(stripChannelSecrets);
    // Channels still waiting for migration keep their plaintext in KV: a generic
    // config write (toggling a channel, changing volume) must not strip those
    // credentials, or the retry after unlock would have nothing to migrate.
    // If the raw KV copy cannot be read, the write must be aborted — writing the
    // sanitized channels would erase plaintext of pending channels permanently.
    if (pendingLegacyMigrations.size > 0) {
      if (!ctx?.storage?.get) {
        setNotice("error", `当前有 ${pendingLegacyMigrations.size} 个渠道的明文凭据尚未迁移，且无法读取现有配置原文；为避免清空这些凭据，本次配置修改未写回。请解锁凭据库完成迁移后再修改配置。`, 10000);
        throw new Error("存在待迁移明文凭据但无法读取配置原文，已中止写回以保护未迁移凭据");
      }
      let rawChannels = null;
      try {
        const rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
        if (rawConfig && typeof rawConfig === "object" && Array.isArray(rawConfig.channels)) {
          rawChannels = rawConfig.channels;
        }
      } catch (err) {
        setNotice("error", `读取现有配置原文失败（${sanitizeErrorText(err)}），为避免擦除待迁移渠道的明文凭据，本次配置修改未写回。`, 10000);
        throw new Error(`读取配置原文失败，已中止写回以保护未迁移凭据：${sanitizeErrorText(err)}`);
      }
      if (!rawChannels) {
        setNotice("error", "读取现有配置原文返回异常，为避免擦除待迁移渠道的明文凭据，本次配置修改未写回。", 10000);
        throw new Error("配置原文不可读，已中止写回以保护未迁移凭据");
      }
      const rawById = new Map(
        rawChannels.filter(c => c && typeof c === "object").map(c => [String(c.id || ""), c]),
      );
      for (let i = 0; i < sanitizedChannels.length; i += 1) {
        const id = String(sanitizedChannels[i].id || "");
        const raw = rawById.get(id);
        if (pendingLegacyMigrations.has(id) && raw && isChannelWithPlaintext(raw)) {
          sanitizedChannels[i] = {
            ...sanitizedChannels[i],
            url: typeof raw.url === "string" ? raw.url : "",
            botToken: typeof raw.botToken === "string" ? raw.botToken : "",
            secret: typeof raw.secret === "string" ? raw.secret : "",
          };
        }
      }
    }
    const sanitized = { ...state.config, channels: sanitizedChannels };
    await ctx.storage.set(STORAGE_CONFIG_KEY, sanitized);
  }

  const dedupArchiveMap = new Map();
  const pendingArchiveKeys = new Map();
  const provisionalSoundKeys = new Set();
  let dedupStateVersion = 0;
  let persistedStateVersion = 0;
  let dedupArchiveVersion = 0;
  let persistedArchiveVersion = 0;
  let archiveShard2Persisted = false;

  function utf8ByteLength(str) {
    if (typeof TextEncoder === "function") {
      return new TextEncoder().encode(str).length;
    }
    return str.length * 3;
  }

  function hashDedupKey(key) {
    const str = String(key || "");
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b1;
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= (code + i);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
    h1 ^= h1 >>> 16;
    h1 = Math.imul(h1, 0x7feb352d);
    h1 ^= h1 >>> 15;
    h2 ^= h2 >>> 13;
    h2 = Math.imul(h2, 0xc2b2ae35);
    h2 ^= h2 >>> 16;
    return (h1 >>> 0).toString(36).padStart(7, "0") + (h2 >>> 0).toString(36).padStart(7, "0");
  }

  function recordEvictedDedupKey(eventKey, ts) {
    const recordTs = typeof ts === "number" && ts > 0 ? ts : 0;
    const fp = hashDedupKey(eventKey);
    if (dedupArchiveMap.has(fp)) dedupArchiveMap.delete(fp);
    dedupArchiveMap.set(fp, recordTs);
    while (dedupArchiveMap.size > DEDUP_ARCHIVE_MAX_ENTRIES) {
      const oldest = dedupArchiveMap.entries().next().value;
      if (!oldest) break;
      const [oldFp, oldTs] = oldest;
      dedupArchiveMap.delete(oldFp);
      if (typeof oldTs === "number" && oldTs > (dedupLedger.evictedCutoffTs || 0)) {
        dedupLedger.evictedCutoffTs = oldTs;
      }
    }
    dedupArchiveVersion += 1;
    pendingArchiveKeys.set(eventKey, { ts: recordTs, version: dedupArchiveVersion });
  }

  function encodeArchiveTs(ts) {
    const n = typeof ts === "number" && Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : 0;
    return n.toString(36).padStart(DEDUP_TS_WIDTH, "0").slice(-DEDUP_TS_WIDTH);
  }

  function decodeArchiveTs(raw) {
    const parsed = parseInt(String(raw || ""), 36);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function appendArchiveFromShard(savedShard) {
    const packed = typeof savedShard?.packed === "string" ? savedShard.packed : "";
    if (!packed) return;
    if (savedShard?.v === 2) {
      for (let i = 0; i + DEDUP_RECORD_WIDTH <= packed.length; i += DEDUP_RECORD_WIDTH) {
        const fp = packed.slice(i, i + DEDUP_FP_WIDTH);
        const ts = decodeArchiveTs(packed.slice(i + DEDUP_FP_WIDTH, i + DEDUP_RECORD_WIDTH));
        dedupArchiveMap.set(fp, ts);
      }
      return;
    }
    for (let i = 0; i + DEDUP_FP_WIDTH <= packed.length; i += DEDUP_FP_WIDTH) {
      dedupArchiveMap.set(packed.slice(i, i + DEDUP_FP_WIDTH), 0);
    }
  }

  async function loadDedupLedger() {
    if (!ctx?.storage?.get) {
      dedupLedgerHydrated = true;
      archiveShard1Hydrated = true;
      archiveShard2Hydrated = true;
      allowanceShard1Hydrated = true;
      allowanceShard2Hydrated = true;
      return;
    }
    const readKey = key => ctx.storage.get(key).then(
      value => ({ ok: true, value }),
      () => ({ ok: false, value: null }),
    );
    try {
      const [savedRes, arch1Res, arch2Res, allow1Res, allow2Res] = await Promise.all([
        readKey(STORAGE_DEDUP_KEY),
        readKey(STORAGE_DEDUP_ARCHIVE_KEY),
        readKey(STORAGE_DEDUP_ARCHIVE_KEY_2),
        readKey(STORAGE_COMPENSATED_ALLOWANCES_KEY),
        readKey(STORAGE_COMPENSATED_ALLOWANCES_KEY_2),
      ]);
      if (disposed) return;
      consumedAllowancesThisSession.clear();
      reconciledDeletedKeysThisSession.clear();
      const nowMs = Date.now();
      dedupLedgerHydrated = savedRes.ok;
      archiveShard1Hydrated = arch1Res.ok;
      archiveShard2Hydrated = arch2Res.ok;
      allowanceShard1Hydrated = allow1Res.ok;
      allowanceShard2Hydrated = allow2Res.ok;
      const saved = savedRes.ok ? savedRes.value : null;
      const savedArchive1 = arch1Res.ok ? arch1Res.value : null;
      const savedArchive2 = arch2Res.ok ? arch2Res.value : null;
      const savedAllowances1 = allow1Res.ok ? allow1Res.value : null;
      const savedAllowances2 = allow2Res.ok ? allow2Res.value : null;
      const loadedShard1 = pruneCompensatedAllowancesObject(savedAllowances1?.entries, nowMs);
      const loadedShard2 = pruneCompensatedAllowancesObject(savedAllowances2?.entries, nowMs);
      persistedAllowanceShard1Keys.clear();
      for (const [k, exp] of Object.entries(loadedShard1)) persistedAllowanceShard1Keys.set(k, exp);
      persistedAllowanceShard2Keys.clear();
      for (const [k, exp] of Object.entries(loadedShard2)) persistedAllowanceShard2Keys.set(k, exp);
      const loadedAllowances = { ...loadedShard1 };
      for (const [k, exp] of Object.entries(loadedShard2)) {
        loadedAllowances[k] = Math.max(loadedAllowances[k] || 0, exp);
      }
      allowanceShard2Persisted = persistedAllowanceShard2Keys.size > 0;
      let hadLegacyAllowances = false;
      persistedLegacyAllowanceKeys.clear();
      if (saved && typeof saved === "object") {
        dedupLedger = {
          keys: saved.keys && typeof saved.keys === "object" ? { ...saved.keys } : {},
          lastSeq: Number(saved.lastSeq) || 0,
          evictedCutoffTs: Number(saved.evictedCutoffTs) || 0,
        };
        if (saved.compensatedAllowances && typeof saved.compensatedAllowances === "object") {
          const legacyLive = pruneCompensatedAllowancesObject(saved.compensatedAllowances, nowMs);
          if (Object.keys(saved.compensatedAllowances).length > 0) {
            hadLegacyAllowances = true;
          }
          for (const [k, exp] of Object.entries(legacyLive)) {
            persistedLegacyAllowanceKeys.set(k, exp);
            loadedAllowances[k] = Math.max(loadedAllowances[k] || 0, exp);
          }
        }
      } else {
        dedupLedger = { keys: {}, lastSeq: 0, evictedCutoffTs: 0 };
      }
      compensatedAllowances = pruneCompensatedAllowancesObject(loadedAllowances, nowMs);
      legacyAllowancesNeedMigration = hadLegacyAllowances;
      dedupArchiveMap.clear();
      pendingArchiveKeys.clear();
      archiveShard2Persisted = Boolean(typeof savedArchive2?.packed === "string" && savedArchive2.packed.length > 0);
      appendArchiveFromShard(savedArchive1);
      appendArchiveFromShard(savedArchive2);
      while (dedupArchiveMap.size > DEDUP_ARCHIVE_MAX_ENTRIES) {
        const oldest = dedupArchiveMap.entries().next().value;
        if (!oldest) break;
        dedupArchiveMap.delete(oldest[0]);
      }
      persistedStateVersion = dedupStateVersion;
      persistedArchiveVersion = dedupArchiveVersion;
    } catch {
      dedupLedger = { keys: {}, lastSeq: 0, evictedCutoffTs: 0 };
      compensatedAllowances = {};
      legacyAllowancesNeedMigration = false;
      allowanceShard2Persisted = false;
      dedupLedgerHydrated = false;
      archiveShard1Hydrated = false;
      archiveShard2Hydrated = false;
      allowanceShard1Hydrated = false;
      allowanceShard2Hydrated = false;
      persistedAllowanceShard1Keys.clear();
      persistedAllowanceShard2Keys.clear();
      persistedLegacyAllowanceKeys.clear();
      dedupArchiveMap.clear();
      pendingArchiveKeys.clear();
    }
  }

  let ledgerPersistChain = Promise.resolve();
  let archivePersistChain = Promise.resolve();
  const DEDUP_LEDGER_SAFE_BYTES = 30 * 1024;

  async function writeDedupLedgerSnapshot(snapMeta) {
    if (!dedupLedgerHydrated) {
      throw new Error("DEDUP_LEDGER_UNHYDRATED");
    }
    if (snapMeta && snapMeta.droppedPinnedLegacy) {
      throw new Error("LEDGER_PINNED_ALLOWANCES_FULL");
    }
    const snapshot = snapMeta && snapMeta.snapshot ? snapMeta.snapshot : snapMeta;
    await ctx.storage.set(STORAGE_DEDUP_KEY, snapshot);
    persistedLegacyAllowanceKeys.clear();
    if (snapshot && snapshot.compensatedAllowances && typeof snapshot.compensatedAllowances === "object") {
      for (const [k, exp] of Object.entries(snapshot.compensatedAllowances)) {
        persistedLegacyAllowanceKeys.set(k, exp);
      }
    }
  }

  function buildDedupLedgerSnapshotWithMeta() {
    const mergedKeys = { ...dedupLedger.keys };
    let effectiveCutoffTs = dedupLedger.evictedCutoffTs || 0;
    const pinnedLegacy = [];
    const freshLegacy = [];
    if (legacyAllowancesNeedMigration) {
      for (const [k, exp] of Object.entries(pruneCompensatedAllowancesObject(compensatedAllowances))) {
        if (!persistedAllowanceShard1Keys.has(k) && !persistedAllowanceShard2Keys.has(k)) {
          if (provisionalSoundKeys.has(k) && typeof mergedKeys[k] === "number") {
            continue;
          }
          if (persistedLegacyAllowanceKeys.has(k)) pinnedLegacy.push([k, exp]);
          else freshLegacy.push([k, exp]);
        }
      }
    }
    pinnedLegacy.sort((a, b) => b[1] - a[1]);
    freshLegacy.sort((a, b) => b[1] - a[1]);
    const orderedLegacy = pinnedLegacy.concat(freshLegacy);

    const makeBaseOnly = () => ({
      keys: mergedKeys,
      lastSeq: dedupLedger.lastSeq,
      evictedCutoffTs: effectiveCutoffTs,
    });
    const LEGACY_FIELD_OVERHEAD = utf8ByteLength(',"compensatedAllowances":{}');
    let totalLegacyExtraBytes = 0;
    if (orderedLegacy.length > 0) {
      totalLegacyExtraBytes = LEGACY_FIELD_OVERHEAD;
      for (let i = 0; i < orderedLegacy.length; i += 1) {
        const [k, exp] = orderedLegacy[i];
        totalLegacyExtraBytes += utf8ByteLength(JSON.stringify(k)) + 1 + String(exp).length + (i > 0 ? 1 : 0);
      }
    }
    if (utf8ByteLength(JSON.stringify(makeBaseOnly())) + totalLegacyExtraBytes > DEDUP_LEDGER_SAFE_BYTES) {
      const evictable = Object.entries(mergedKeys)
        .filter(([k, ts]) => !provisionalSoundKeys.has(k) && !hasUnheardSoundCompensation(k, ts))
        .sort((a, b) => (a[1] || 0) - (b[1] || 0));
      for (const [k, ts] of evictable) {
        delete mergedKeys[k];
        if (typeof ts === "number" && ts > effectiveCutoffTs) {
          effectiveCutoffTs = ts;
        }
        if (utf8ByteLength(JSON.stringify(makeBaseOnly())) + totalLegacyExtraBytes <= DEDUP_LEDGER_SAFE_BYTES) {
          break;
        }
      }
    }
    const keepLegacyAllowances = {};
    let legacyCount = 0;
    let droppedPinnedLegacy = false;
    if (orderedLegacy.length > 0) {
      let usedBytes = utf8ByteLength(JSON.stringify(makeBaseOnly())) + LEGACY_FIELD_OVERHEAD;
      for (const [k, exp] of pinnedLegacy) {
        const pairBytes = utf8ByteLength(JSON.stringify(k)) + 1 + String(exp).length + (legacyCount > 0 ? 1 : 0);
        if (usedBytes + pairBytes <= DEDUP_LEDGER_SAFE_BYTES) {
          keepLegacyAllowances[k] = exp;
          usedBytes += pairBytes;
          legacyCount += 1;
        } else {
          droppedPinnedLegacy = true;
        }
      }
      for (const [k, exp] of freshLegacy) {
        const pairBytes = utf8ByteLength(JSON.stringify(k)) + 1 + String(exp).length + (legacyCount > 0 ? 1 : 0);
        if (usedBytes + pairBytes <= DEDUP_LEDGER_SAFE_BYTES) {
          keepLegacyAllowances[k] = exp;
          usedBytes += pairBytes;
          legacyCount += 1;
        }
      }
    }
    const makeBaseCandidate = () => ({
      keys: mergedKeys,
      lastSeq: dedupLedger.lastSeq,
      evictedCutoffTs: effectiveCutoffTs,
      ...(legacyCount > 0 ? { compensatedAllowances: keepLegacyAllowances } : {}),
    });
    if (pendingArchiveKeys.size > 0) {
      const pendingSorted = Array.from(pendingArchiveKeys.entries())
        .filter(([k]) => typeof mergedKeys[k] !== "number")
        .sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
      for (let i = 0; i < pendingSorted.length; i += 1) {
        const [k, meta] = pendingSorted[i];
        if (meta.ts > 0 && meta.ts <= effectiveCutoffTs) continue;
        mergedKeys[k] = meta.ts;
        const candidate = makeBaseCandidate();
        if (utf8ByteLength(JSON.stringify(candidate)) > DEDUP_LEDGER_SAFE_BYTES) {
          delete mergedKeys[k];
          for (let j = i; j < pendingSorted.length; j += 1) {
            const omittedTs = pendingSorted[j][1].ts || 0;
            if (omittedTs > effectiveCutoffTs) effectiveCutoffTs = omittedTs;
          }
          break;
        }
      }
    }
    return { snapshot: makeBaseCandidate(), droppedPinnedLegacy };
  }

  function persistDedupLedgerNow({ force = false, minVersion = 0 } = {}) {
    if (!ctx?.storage?.set) return Promise.resolve(true);
    const writePromise = ledgerPersistChain.then(async () => {
      const targetVersion = Math.max(dedupStateVersion, minVersion);
      if (!force && persistedStateVersion >= targetVersion) {
        return true;
      }
      try {
        if (!dedupLedgerHydrated) {
          await rehydrateDedupLedgerIfNeeded();
        }
        await ensureLegacyAllowancesMigratedBeforeLedgerWrite();
        const batchStateVersion = dedupStateVersion;
        const snapMeta = buildDedupLedgerSnapshotWithMeta();
        await writeDedupLedgerSnapshot(snapMeta);
        persistedStateVersion = Math.max(persistedStateVersion, batchStateVersion);
        return true;
      } catch {
        return false;
      }
    });
    ledgerPersistChain = writePromise.then(() => undefined, () => undefined);
    return writePromise;
  }

  function scheduleArchivePersist() {
    if (!ctx?.storage?.set) return Promise.resolve();
    const task = archivePersistChain
      .then(async () => {
        while (persistedArchiveVersion < dedupArchiveVersion) {
          // Freeze one synchronous batch snapshot of archive shards and ensure
          // STORAGE_DEDUP_KEY has durably committed at least that state version
          // BEFORE touching either archive shard. Because ledgerPersistChain is
          // independent of archivePersistChain, concurrent notifications still
          // commit directly to STORAGE_DEDUP_KEY even while shard 2 is blocked.
          let batchStateVersion = 0;
          let batchArchiveVersion = 0;
          let shard1 = "";
          let shard2 = "";
          let needShard2 = false;
          while (true) {
            if (!archiveShard1Hydrated || !archiveShard2Hydrated) {
              await rehydrateArchiveShardsIfNeeded();
            }
            batchStateVersion = dedupStateVersion;
            batchArchiveVersion = dedupArchiveVersion;
            const records = [];
            for (const [fp, ts] of dedupArchiveMap.entries()) {
              records.push(fp + encodeArchiveTs(ts));
            }
            shard1 = records.slice(0, DEDUP_ARCHIVE_SHARD_ENTRIES).join("");
            shard2 = records.slice(DEDUP_ARCHIVE_SHARD_ENTRIES, DEDUP_ARCHIVE_MAX_ENTRIES).join("");
            needShard2 = Boolean(shard2 || dedupArchiveMap.size >= DEDUP_ARCHIVE_SHARD_ENTRIES || archiveShard2Persisted);
            await persistDedupLedgerNow({ force: persistedStateVersion < batchStateVersion });
            if (persistedStateVersion >= batchStateVersion && dedupArchiveVersion === batchArchiveVersion) {
              break;
            }
            if (persistedStateVersion < batchStateVersion) {
              // Ledger write failed; do not advance archive shards ahead of ledger.
              return;
            }
          }
          if (!archiveShard1Hydrated || (needShard2 && !archiveShard2Hydrated)) {
            return;
          }
          let archiveCommitted = false;
          try {
            await ctx.storage.set(STORAGE_DEDUP_ARCHIVE_KEY, { v: 2, packed: shard1 });
            if (needShard2) {
              await ctx.storage.set(STORAGE_DEDUP_ARCHIVE_KEY_2, { v: 2, packed: shard2 });
              archiveShard2Persisted = true;
            }
            persistedArchiveVersion = Math.max(persistedArchiveVersion, batchArchiveVersion);
            for (const [k, meta] of pendingArchiveKeys.entries()) {
              if (meta.version <= batchArchiveVersion) {
                pendingArchiveKeys.delete(k);
              }
            }
            archiveCommitted = true;
          } catch {
            // STORAGE_DEDUP_KEY already persisted every key up through
            // batchStateVersion (including pendingArchiveKeys & evictedCutoffTs).
            return;
          }
          if (archiveCommitted) {
            await persistDedupLedgerNow({ force: true });
          }
        }
      })
      .catch(() => {});
    archivePersistChain = task;
    return task;
  }

  function saveDedupLedger() {
    const ledgerPromise = persistDedupLedgerNow();
    if (persistedArchiveVersion < dedupArchiveVersion) {
      void scheduleArchivePersist();
    }
    return ledgerPromise;
  }

  async function loadConsumerWatermark() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_WATERMARK_KEY);
      if (disposed) return;
      const ts = Number(saved?.sinceTs ?? saved?.ts);
      if (Number.isFinite(ts) && ts > 0) {
        consumerSinceTs = hasPersistedWatermark && consumerSinceTs > 0
          ? Math.min(consumerSinceTs, ts)
          : ts;
        hasPersistedWatermark = true;
      }
    } catch {}
  }

  function saveConsumerWatermark(ts) {
    if (!ctx?.storage?.set) return Promise.resolve();
    const numericTs = Number(ts);
    if (!Number.isFinite(numericTs) || numericTs <= 0) return Promise.resolve();
    if (!hasPersistedWatermark || consumerSinceTs <= 0) {
      consumerSinceTs = numericTs;
      hasPersistedWatermark = true;
    }
    const valueToSave = consumerSinceTs;
    watermarkPersistChain = watermarkPersistChain
      .then(() => ctx.storage.set(STORAGE_WATERMARK_KEY, { sinceTs: valueToSave, ts: valueToSave }))
      .catch(() => {});
    return watermarkPersistChain;
  }

  async function persistInitialConsumerWatermarkIfNeeded() {
    if (disposed || !leaseHeld || hasPersistedWatermark) return;
    await saveConsumerWatermark(activatedAtMs);
  }

  function evictOverflowDedupKeys() {
    const entries = Object.entries(dedupLedger.keys);
    const overflow = entries.length - DEDUP_MAX_ENTRIES;
    if (overflow <= 0) return false;
    const evictable = entries.filter(([k]) => !provisionalSoundKeys.has(k));
    if (evictable.length === 0) return false;
    evictable.sort((a, b) => a[1] - b[1]);
    const toEvict = evictable.slice(0, Math.min(overflow, evictable.length));
    for (const [key, ts] of toEvict) {
      recordEvictedDedupKey(key, ts);
      delete dedupLedger.keys[key];
    }
    return toEvict.length > 0;
  }

  function markDedupKey(eventKey, nowMs, eventTs = 0) {
    if (!eventKey) return Promise.resolve(true);
    const recordTs = typeof eventTs === "number" && eventTs > 0 ? eventTs : nowMs;
    dedupLedger.keys[eventKey] = recordTs;
    const hadAllowance = Object.prototype.hasOwnProperty.call(compensatedAllowances, eventKey);
    if (hadAllowance) {
      delete compensatedAllowances[eventKey];
      consumedAllowancesThisSession.add(eventKey);
    }
    evictOverflowDedupKeys();
    dedupStateVersion += 1;
    const ledgerPromise = saveDedupLedger();
    if (hadAllowance) {
      return Promise.all([ledgerPromise, persistCompensatedAllowancesNow()]).then(([ok]) => ok);
    }
    return ledgerPromise;
  }

  function restoreProvisionalSoundKeyInMemory(eventKey, hadKey, prevKeyTs) {
    provisionalSoundKeys.delete(eventKey);
    if (hadKey) {
      dedupLedger.keys[eventKey] = prevKeyTs;
    } else {
      delete dedupLedger.keys[eventKey];
    }
  }

  function commitSoundDedupKey(eventKey, nowMs, eventTs = 0) {
    if (!eventKey) return Promise.resolve({ committed: true, hadKey: false, prevKeyTs: undefined });
    const recordTs = typeof eventTs === "number" && eventTs > 0 ? eventTs : nowMs;
    if (!ctx?.storage?.set) {
      if (disposed) return Promise.resolve({ committed: false, hadKey: false, prevKeyTs: undefined });
      const hadKey = Object.prototype.hasOwnProperty.call(dedupLedger.keys, eventKey);
      const prevKeyTs = hadKey ? dedupLedger.keys[eventKey] : undefined;
      provisionalSoundKeys.add(eventKey);
      dedupLedger.keys[eventKey] = recordTs;
      dedupStateVersion += 1;
      return Promise.resolve({ committed: true, hadKey, prevKeyTs, recordTs });
    }
    const writePromise = ledgerPersistChain.then(async () => {
      if (disposed) {
        return { committed: false, hadKey: false, prevKeyTs: undefined, recordTs };
      }
      if (!dedupLedgerHydrated) {
        await rehydrateDedupLedgerIfNeeded();
      }
      if (disposed || !dedupLedgerHydrated) {
        return { committed: false, hadKey: false, prevKeyTs: undefined, recordTs };
      }
      const hadKey = Object.prototype.hasOwnProperty.call(dedupLedger.keys, eventKey);
      const prevKeyTs = hadKey ? dedupLedger.keys[eventKey] : undefined;
      if (hadKey && typeof prevKeyTs === "number" && !hasUnheardSoundCompensation(eventKey, prevKeyTs)) {
        return { committed: false, alreadyDeduped: true, hadKey, prevKeyTs, recordTs };
      }
      provisionalSoundKeys.add(eventKey);
      dedupLedger.keys[eventKey] = recordTs;
      dedupStateVersion += 1;
      const batchStateVersion = dedupStateVersion;
      try {
        await ensureLegacyAllowancesMigratedBeforeLedgerWrite();
        await writeDedupLedgerSnapshot(buildDedupLedgerSnapshotWithMeta());
        persistedStateVersion = Math.max(persistedStateVersion, batchStateVersion);
      } catch {
        restoreProvisionalSoundKeyInMemory(eventKey, hadKey, prevKeyTs);
        return { committed: false, hadKey, prevKeyTs, recordTs };
      }
      if (disposed) {
        restoreProvisionalSoundKeyInMemory(eventKey, hadKey, prevKeyTs);
        dedupStateVersion += 1;
        const rollbackVersion = dedupStateVersion;
        try {
          await writeDedupLedgerSnapshot(buildDedupLedgerSnapshotWithMeta());
          persistedStateVersion = Math.max(persistedStateVersion, rollbackVersion);
          return { committed: false, unrollableDispose: false, hadKey, prevKeyTs, recordTs };
        } catch {
          // Rollback write failed (e.g. core already revoked the plugin token
          // before notifying frontend dispose). Keep the committed key in
          // memory and signal the caller to finish playing the already-committed
          // sound once during drain.
          dedupLedger.keys[eventKey] = recordTs;
          provisionalSoundKeys.add(eventKey);
          return { committed: true, unrollableDispose: true, hadKey, prevKeyTs, recordTs };
        }
      }
      return { committed: true, unrollableDispose: false, hadKey, prevKeyTs, recordTs };
    });
    ledgerPersistChain = writePromise.then(() => undefined, () => undefined);
    return writePromise;
  }

  function rollbackSoundDedupKey(eventKey, hadKey = false, prevKeyTs = undefined) {
    if (!eventKey) return Promise.resolve(true);
    if (!ctx?.storage?.set) {
      restoreProvisionalSoundKeyInMemory(eventKey, hadKey, prevKeyTs);
      return Promise.resolve(true);
    }
    const writePromise = ledgerPersistChain.then(async () => {
      const committedTs = dedupLedger.keys[eventKey];
      restoreProvisionalSoundKeyInMemory(eventKey, hadKey, prevKeyTs);
      dedupStateVersion += 1;
      const rollbackVersion = dedupStateVersion;
      try {
        await writeDedupLedgerSnapshot(buildDedupLedgerSnapshotWithMeta());
        persistedStateVersion = Math.max(persistedStateVersion, rollbackVersion);
        return true;
      } catch {
        if (typeof committedTs === "number") {
          dedupLedger.keys[eventKey] = committedTs;
          provisionalSoundKeys.add(eventKey);
        }
        return false;
      }
    });
    ledgerPersistChain = writePromise.then(() => undefined, () => undefined);
    return writePromise;
  }

  function finalizeSoundDedupKey(eventKey) {
    if (!eventKey) return;
    provisionalSoundKeys.delete(eventKey);
    if (evictOverflowDedupKeys()) {
      dedupStateVersion += 1;
      void saveDedupLedger();
    }
  }

  function reconcilePendingUnheardCompensations() {
    if (disposed || !leaseHeld) return Promise.resolve();
    const run = ledgerPersistChain.then(async () => {
      if (disposed || !leaseHeld) return;
      const store = readUnheardCompensationStore();
      if (store.size === 0) return;
      if (!dedupLedgerHydrated) {
        await rehydrateDedupLedgerIfNeeded();
      }
      const matched = [];
      for (const [k, entry] of store.entries()) {
        if (provisionalSoundKeys.has(k)) continue;
        if (typeof dedupLedger.keys[k] === "number" && dedupLedger.keys[k] === entry.recordTs) {
          matched.push([k, entry.recordTs, entry.expiresAt]);
        }
      }
      if (matched.length === 0) return;
      const prevAllowances = new Map();
      const prevLegacyMigration = legacyAllowancesNeedMigration;
      for (const [k, _ts, expiresAt] of matched) {
        if (Object.prototype.hasOwnProperty.call(compensatedAllowances, k)) {
          prevAllowances.set(k, compensatedAllowances[k]);
        }
        consumedAllowancesThisSession.delete(k);
        compensatedAllowances[k] = Math.max(compensatedAllowances[k] || 0, expiresAt);
      }
      const allowancesRes = await persistCompensatedAllowancesNow();
      if (!allowancesRes.ok) {
        for (const [k] of matched) {
          if (prevAllowances.has(k)) {
            compensatedAllowances[k] = prevAllowances.get(k);
          } else {
            delete compensatedAllowances[k];
          }
        }
        return;
      }
      if (allowancesRes.allPersisted) {
        legacyAllowancesNeedMigration = false;
      } else {
        legacyAllowancesNeedMigration = true;
      }
      let reconciledMatched = matched;
      let snapMeta = null;
      if (ctx?.storage?.set) {
        for (const [k] of matched) {
          delete dedupLedger.keys[k];
        }
        reconciledMatched = matched.slice();
        while (true) {
          snapMeta = buildDedupLedgerSnapshotWithMeta();
          const persistedInLedger = snapMeta.snapshot.compensatedAllowances || {};
          const nextReconciled = [];
          const unpersistedNow = [];
          for (const item of reconciledMatched) {
            const [k] = item;
            if (
              persistedAllowanceShard1Keys.has(k)
              || persistedAllowanceShard2Keys.has(k)
              || Object.prototype.hasOwnProperty.call(persistedInLedger, k)
            ) {
              nextReconciled.push(item);
            } else {
              unpersistedNow.push(item);
            }
          }
          if (unpersistedNow.length === 0) break;
          for (const [k, ts] of unpersistedNow) {
            dedupLedger.keys[k] = ts;
            if (prevAllowances.has(k)) {
              compensatedAllowances[k] = prevAllowances.get(k);
            } else {
              delete compensatedAllowances[k];
            }
          }
          reconciledMatched = nextReconciled;
          if (reconciledMatched.length === 0) break;
        }
        if (reconciledMatched.length === 0) {
          legacyAllowancesNeedMigration = prevLegacyMigration;
          return;
        }
        const stillUnsharded = Object.keys(pruneCompensatedAllowancesObject(compensatedAllowances)).some(
          k => !persistedAllowanceShard1Keys.has(k) && !persistedAllowanceShard2Keys.has(k),
        );
        legacyAllowancesNeedMigration = stillUnsharded;
      } else {
        for (const [k] of reconciledMatched) {
          delete dedupLedger.keys[k];
        }
      }
      for (const [k] of reconciledMatched) {
        clearInMemoryDedupForCompensatedKey(k);
      }
      dedupStateVersion += 1;
      const batchStateVersion = dedupStateVersion;
      let saved = true;
      if (ctx?.storage?.set) {
        try {
          await writeDedupLedgerSnapshot(snapMeta);
          persistedStateVersion = Math.max(persistedStateVersion, batchStateVersion);
        } catch {
          saved = false;
        }
      }
      if (saved) {
        for (const [k] of reconciledMatched) {
          reconciledDeletedKeysThisSession.add(k);
          consumeUnheardSoundCompensation(k);
        }
      } else {
        for (const [k, ts] of reconciledMatched) {
          dedupLedger.keys[k] = ts;
          if (prevAllowances.has(k)) {
            compensatedAllowances[k] = prevAllowances.get(k);
          } else {
            delete compensatedAllowances[k];
          }
        }
        legacyAllowancesNeedMigration = prevLegacyMigration;
        void persistCompensatedAllowancesNow();
      }
    });
    ledgerPersistChain = run.then(() => undefined, () => undefined);
    return run;
  }

  function hasRecordedDedupKey(eventKey) {
    if (!eventKey) return false;
    return typeof dedupLedger.keys[eventKey] === "number" || dedupArchiveMap.has(hashDedupKey(eventKey));
  }

  function isDuplicateEvent(eventKey, eventTs, nowMs) {
    if (!eventKey) return false;
    const ledgerTs = dedupLedger.keys[eventKey];
    if (typeof ledgerTs === "number") {
      if (hasUnheardSoundCompensation(eventKey, ledgerTs)) {
        return false;
      }
      return true;
    }
    if (hasCompensatedReplayAllowance(eventKey, nowMs || Date.now())) {
      return false;
    }
    if (dedupArchiveMap.has(hashDedupKey(eventKey))) return true;
    const baseSince = hasPersistedWatermark && consumerSinceTs > 0 ? consumerSinceTs : activatedAtMs;
    const watermarkCutoff = Math.max(
      baseSince - EVENT_REPLAY_GRACE_MS,
      activatedAtMs - PENDING_CHANNEL_RETRY_MAX_MS,
    );
    if (typeof eventTs === "number" && eventTs > 0) {
      if (eventTs < watermarkCutoff) return true;
      if (dedupLedger.evictedCutoffTs > 0 && eventTs <= dedupLedger.evictedCutoffTs) return true;
    }
    return false;
  }

  function leaseAtomicApi() {
    const s = ctx?.storage;
    if (s && typeof s.claimLease === "function" && typeof s.renewLease === "function" && typeof s.releaseLease === "function") {
      return s;
    }
    return null;
  }

  // Lease ownership uses the host's atomic SQLite-backed lease API when
  // available: a single INSERT/UPDATE transaction decides claim/renew/release
  // so two windows can never both acquire the lease via interleaved
  // read-modify-write. Legacy storage mocks with only get/set fall back to the
  // previous read-verify-write flow. Every await-return path re-checks
  // `disposed`: a lease granted while the instance was shutting down is
  // released immediately (best-effort) instead of lingering until TTL expiry.
  async function tryAcquireConsumerLease() {
    const atomic = leaseAtomicApi();
    if (atomic) {
      try {
        const res = await atomic.claimLease(STORAGE_LEASE_KEY, instanceId, LEASE_TTL_MS);
        if (disposed) {
          if (res && res.acquired === true) {
            try { await atomic.releaseLease(STORAGE_LEASE_KEY, instanceId); } catch {}
          }
          return false;
        }
        if (res && res.acquired === true) {
          leaseHeld = true;
          return true;
        }
        return false;
      } catch {
        return false;
      }
    }
    if (!ctx?.storage?.get || !ctx?.storage?.set) return false;
    const nowMs = Date.now();
    try {
      const current = await ctx.storage.get(STORAGE_LEASE_KEY);
      const valid = current
        && typeof current === "object"
        && typeof current.instanceId === "string"
        && typeof current.expiresAtMs === "number"
        && current.expiresAtMs > nowMs;
      if (valid && current.instanceId !== instanceId) {
        return false;
      }
      await ctx.storage.set(STORAGE_LEASE_KEY, {
        instanceId,
        acquiredAtMs: nowMs,
        expiresAtMs: nowMs + LEASE_TTL_MS,
      });
      const verify = await ctx.storage.get(STORAGE_LEASE_KEY);
      if (disposed) {
        if (verify && typeof verify === "object" && verify.instanceId === instanceId) {
          try { await ctx.storage.set(STORAGE_LEASE_KEY, null); } catch {}
        }
        return false;
      }
      if (verify && typeof verify === "object" && verify.instanceId === instanceId) {
        leaseHeld = true;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  let drainingForDispose = false;

  async function renewConsumerLease() {
    const atomic = leaseAtomicApi();
    if (atomic) {
      if (!leaseHeld) return false;
      try {
        const res = await atomic.renewLease(STORAGE_LEASE_KEY, instanceId, LEASE_TTL_MS);
        if (disposed && !drainingForDispose) {
          if (res && res.renewed === true) {
            try { await atomic.releaseLease(STORAGE_LEASE_KEY, instanceId); } catch {}
          }
          leaseHeld = false;
          return false;
        }
        if (res && res.renewed === true) {
          return true;
        }
        if (!drainingForDispose || (res && res.owner && res.owner !== instanceId)) {
          leaseHeld = false;
        }
        return false;
      } catch {
        if (!drainingForDispose) {
          leaseHeld = false;
        }
        return false;
      }
    }
    if (!leaseHeld || !ctx?.storage?.set) return false;
    const nowMs = Date.now();
    try {
      const current = await ctx.storage.get(STORAGE_LEASE_KEY);
      if (!current || typeof current !== "object" || (current.instanceId !== instanceId && current.expiresAtMs > nowMs)) {
        leaseHeld = false;
        return false;
      }
      await ctx.storage.set(STORAGE_LEASE_KEY, {
        instanceId,
        acquiredAtMs: nowMs,
        expiresAtMs: nowMs + LEASE_TTL_MS,
      });
      if (disposed && !drainingForDispose) {
        try { await ctx.storage.set(STORAGE_LEASE_KEY, null); } catch {}
        leaseHeld = false;
        return false;
      }
      return true;
    } catch {
      if (!drainingForDispose) {
        leaseHeld = false;
      }
      return false;
    }
  }

  async function releaseConsumerLease() {
    const atomic = leaseAtomicApi();
    if (atomic) {
      if (!leaseHeld) return;
      try {
        await atomic.releaseLease(STORAGE_LEASE_KEY, instanceId);
      } catch {
        // best-effort release
      }
      leaseHeld = false;
      return;
    }
    if (!leaseHeld || !ctx?.storage?.get || !ctx?.storage?.set) {
      leaseHeld = false;
      return;
    }
    try {
      const current = await ctx.storage.get(STORAGE_LEASE_KEY);
      if (current && typeof current === "object" && current.instanceId === instanceId) {
        await ctx.storage.set(STORAGE_LEASE_KEY, null);
      }
    } catch {
      // best-effort release
    }
    leaseHeld = false;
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
      target: redactText(String(entry.target || "--")),
      status: entry.status || "ok",
      detail: redactText(truncateText(String(entry.detail || ""), 180)),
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
        setNotice("error", `读取自定义音频库失败：${sanitizeErrorText(err)}`);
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
        setNotice("error", `导入音频失败：${sanitizeErrorText(err)}`);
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
        setNotice("error", `删除音频失败：${sanitizeErrorText(err)}`);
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
      setNotice("error", `试听失败：${sanitizeErrorText(err)}`);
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
    const typeLabel = CHANNEL_TYPE_MAP[ch.type]?.shortLabel || ch.type;
    const hostLabel = ch.host || "";
    const redactedTarget = `${typeLabel} · ${ch.name || "未命名"}${hostLabel ? ` (${hostLabel})` : (ch.hasUrl ? " (已加密保存)" : " (未保存)")}`;

    if (!ch.hasUrl && !(ch.type === "telegram" && ch.hasBotToken)) {
      const detail = "渠道尚未保存加密凭据，请先在凭据库解锁状态下保存渠道";
      await appendAudit({
        kind: "webhook",
        event: notification.event,
        target: redactedTarget,
        status: "failed",
        detail,
      });
      return { ok: false, status: 0, summary: detail, target: redactedTarget };
    }

    try {
      const requestParams = {
        channelId: ch.id,
        type: ch.type,
        event: String(notification.event || "test"),
        title: String(notification.title || ""),
        summary: String(notification.summary || ""),
        sessionId: String(notification.sessionId || ""),
        sessionLabel: String(notification.sessionLabel || notification.sessionTitle || ""),
        timestampIso: String(notification.timestamp || formatIsoTimestamp(Date.now())),
        feishuMsgType: ch.feishuMsgType || undefined,
        chatId: ch.chatId || undefined,
        barkGroup: ch.barkGroup || undefined,
        barkSound: ch.barkSound || undefined,
        barkLevel: ch.barkLevel || undefined,
      };
      if (notification.dedupeKey) {
        requestParams.dedupeKey = String(notification.dedupeKey);
      }
      const res = await coreRequest("notify.channel.send", requestParams);
      const ok = Boolean(res?.ok);
      const status = Number(res?.status) || 0;
      if (res?.deduped === true) {
        return { ok: true, status, summary: "deduped", target: redactedTarget, deduped: true };
      }
      const inFlight = Boolean(res?.inFlight) || Boolean(res?.in_flight);
      const retryable = Boolean(res?.retryable);
      if (inFlight) {
        // The core reports another request already owns this send: not delivered
        // here, not failed either. Record a neutral audit entry and report a
        // non-ok result so callers never treat it as a confirmed delivery.
        await appendAudit({
          kind: "webhook",
          event: notification.event,
          target: redactedTarget,
          status: "skipped",
          detail: `通知正在其他请求中发送（inFlight${retryable ? "，可重试" : ""}），本次未投递`,
        });
        return { ok: false, status, summary: "inFlight", target: redactedTarget, deduped: false, inFlight: true, retryable };
      }
      const safeSummary = redactText(truncateText(stripHtmlTags(String(res?.summary || (ok ? "已送达" : "发送失败"))), 140));
      await appendAudit({
        kind: "webhook",
        event: notification.event,
        target: redactedTarget,
        status: ok ? "ok" : "failed",
        detail: `HTTP ${status} · ${safeSummary}${retryable && !ok ? " · 可重试" : ""}`,
      });
      return {
        ok,
        status,
        summary: safeSummary,
        target: redactedTarget,
        deduped: false,
        retryable: retryable && !ok,
      };
    } catch (err) {
      const errCode = String(err?.code || err?.data?.code || "").trim();
      const errStatus = Number(err?.status || err?.statusCode || 0);
      if (errCode === "PLUGIN_NOTIFY_IN_FLIGHT" || errCode === "PLUGIN_NOTIFY_PRIOR_FAILED") {
        await appendAudit({
          kind: "webhook",
          event: notification.event,
          target: redactedTarget,
          status: "skipped",
          detail: errCode === "PLUGIN_NOTIFY_IN_FLIGHT"
            ? "通知正在其他请求中发送（可重试），本次未重复投递"
            : "前序并发通知发送失败（可重试），本次未计为已送达",
        });
        return {
          ok: false,
          status: errStatus || 409,
          summary: "inFlight",
          target: redactedTarget,
          deduped: false,
          inFlight: true,
          retryable: true,
        };
      }
      const safeErr = sanitizeErrorText(err);
      await appendAudit({
        kind: "webhook",
        event: notification.event,
        target: redactedTarget,
        status: "failed",
        detail: safeErr,
      });
      return {
        ok: false,
        status: errStatus,
        summary: safeErr,
        target: redactedTarget,
        deduped: false,
      };
    }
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

  const inFlightDispatchKeys = new Set();

  // Per-channel pending retry state for events whose webhook returned a
  // retryable inFlight response. Keyed by the stable event dedupe key so an
  // event-pump replay can re-send ONLY the channels that have not succeeded
  // yet (a channel that already delivered must never be sent again), reusing
  // the first pass's filter/cooldown decision instead of being blocked by the
  // 30s cooldown and wrongly written into the permanent dedupe ledger.
  // Persisted to storage so a plugin reload / lease takeover keeps unfinished
  // retries alive: pendingChannelDeliveries is hydrated from
  // STORAGE_PENDING_RETRY_KEY on activation and every update is written back.
  const pendingChannelDeliveries = new Map();
  let pendingPersistChain = Promise.resolve();
  const activeDispatchPromises = new Set();
  const PENDING_CHANNEL_RETRY_MAX_ENTRIES = 200;

  function prunePendingChannelDeliveries(nowMs) {
    for (const [key, state] of pendingChannelDeliveries) {
      if (!state || typeof state.at !== "number" || nowMs - state.at > PENDING_CHANNEL_RETRY_MAX_MS) {
        pendingChannelDeliveries.delete(key);
      }
    }
    while (pendingChannelDeliveries.size > PENDING_CHANNEL_RETRY_MAX_ENTRIES) {
      const oldest = pendingChannelDeliveries.keys().next().value;
      if (oldest === undefined) break;
      pendingChannelDeliveries.delete(oldest);
    }
  }

  function serializePendingChannelDeliveries() {
    const out = {};
    for (const [key, state] of pendingChannelDeliveries) {
      out[key] = {
        channels: [...(state.channels instanceof Set ? state.channels : [])],
        delivered: [...(state.delivered instanceof Set ? state.delivered : [])],
        decision: state.decision && typeof state.decision === "object"
          ? {
            allowWebhook: Boolean(state.decision.allowWebhook),
            allowSound: Boolean(state.decision.allowSound),
            soundId: String(state.decision.soundId || ""),
            reason: String(state.decision.reason || ""),
            skippedByDnd: Boolean(state.decision.skippedByDnd),
          }
          : null,
        at: state.at,
      };
    }
    return out;
  }

  function applyPendingChannelDeliveriesSnapshot(saved) {
    pendingChannelDeliveries.clear();
    if (!saved || typeof saved !== "object") return;
    const nowMs = Date.now();
    for (const [key, state] of Object.entries(saved)) {
      if (!state || typeof state !== "object") continue;
      if (typeof state.at !== "number" || nowMs - state.at > PENDING_CHANNEL_RETRY_MAX_MS) continue;
      pendingChannelDeliveries.set(key, {
        channels: new Set(Array.isArray(state.channels) ? state.channels.map(String) : []),
        delivered: new Set(Array.isArray(state.delivered) ? state.delivered.map(String) : []),
        decision: state.decision && typeof state.decision === "object" ? state.decision : null,
        at: state.at,
      });
    }
  }

  function hasPendingRetryForKey(eventKey, nowMs = Date.now()) {
    if (!eventKey) return false;
    const rec = pendingChannelDeliveries.get(eventKey);
    return Boolean(
      rec
      && rec.channels instanceof Set
      && rec.channels.size > 0
      && (typeof rec.at !== "number" || nowMs - rec.at <= PENDING_CHANNEL_RETRY_MAX_MS),
    );
  }

  async function rehydratePendingRetriesIfNeeded() {
    if (pendingRetriesHydrated || !ctx?.storage?.get) return true;
    if (pendingRetriesHydrateInFlight) return pendingRetriesHydrateInFlight;
    const p = (async () => {
      try {
        const saved = await ctx.storage.get(STORAGE_PENDING_RETRY_KEY);
        if (pendingRetriesHydrated || disposed) return pendingRetriesHydrated;
        if (saved && typeof saved === "object") {
          const nowMs = Date.now();
          for (const [key, entry] of Object.entries(saved)) {
            if (!entry || typeof entry !== "object") continue;
            if (typeof entry.at !== "number" || nowMs - entry.at > PENDING_CHANNEL_RETRY_MAX_MS) continue;
            if (droppedPendingRetriesThisSession.has(key) || pendingChannelDeliveries.has(key)) continue;
            pendingChannelDeliveries.set(key, {
              channels: new Set(Array.isArray(entry.channels) ? entry.channels.map(String) : []),
              delivered: new Set(Array.isArray(entry.delivered) ? entry.delivered.map(String) : []),
              decision: entry.decision && typeof entry.decision === "object" ? entry.decision : null,
              at: entry.at,
            });
          }
        }
        pendingRetriesHydrated = true;
        return true;
      } catch {
        return false;
      } finally {
        if (pendingRetriesHydrateInFlight === p) {
          pendingRetriesHydrateInFlight = null;
        }
      }
    })();
    pendingRetriesHydrateInFlight = p;
    return p;
  }

  async function loadPendingChannelDeliveries() {
    if (!ctx?.storage?.get) {
      pendingRetriesHydrated = true;
      return;
    }
    try {
      const saved = await ctx.storage.get(STORAGE_PENDING_RETRY_KEY);
      if (disposed) return;
      droppedPendingRetriesThisSession.clear();
      applyPendingChannelDeliveriesSnapshot(saved);
      pendingRetriesHydrated = true;
    } catch {
      pendingRetriesHydrated = false;
    }
  }

  function persistPendingChannelDeliveries() {
    if (!ctx?.storage?.set) return Promise.resolve(true);
    // Serialize writes and always serialize the LATEST in-memory snapshot at
    // write time (chained tail read), so concurrent updates can never persist
    // a stale snapshot over a newer one.
    let ok = false;
    const writePromise = pendingPersistChain.then(async () => {
      try {
        if (!pendingRetriesHydrated) {
          await rehydratePendingRetriesIfNeeded();
        }
        if (!pendingRetriesHydrated) {
          return false;
        }
        await ctx.storage.set(STORAGE_PENDING_RETRY_KEY, serializePendingChannelDeliveries());
        ok = true;
      } catch {
        ok = false;
      }
      return ok;
    });
    pendingPersistChain = writePromise.then(() => undefined, () => undefined);
    return writePromise;
  }

  function dropPendingChannelDelivery(eventKey) {
    const existed = pendingChannelDeliveries.delete(eventKey);
    if (existed) {
      droppedPendingRetriesThisSession.add(eventKey);
      void persistPendingChannelDeliveries();
    }
  }

  function trackPendingChannelDelivery(eventKey, state, nowMs) {
    prunePendingChannelDeliveries(nowMs);
    droppedPendingRetriesThisSession.delete(eventKey);
    pendingChannelDeliveries.set(eventKey, state);
    return persistPendingChannelDeliveries();
  }

  function dispatchEvent(eventKind, opts) {
    const p = runDispatchEvent(eventKind, opts);
    activeDispatchPromises.add(p);
    p.finally(() => {
      activeDispatchPromises.delete(p);
    });
    return p;
  }

  async function runDispatchEvent(eventKind, {
    title,
    summary,
    sessionId = "",
    sessionTitle = "",
    sessionLabel = "",
    eventKey = "",
    eventTs = 0,
    durationSec = null,
    outboundEvent = "",
    force = false,
    nowMs = Date.now(),
    onRetryableInFlight = null,
  }) {
    if (disposed) return;
    if (!force && leaseHeld === false && !(await tryAcquireConsumerLease())) {
      if (!disposed) {
        clearInMemorySeenForRetry(eventKey);
        onRetryableInFlight?.({ persistedPendingRetry: false });
      }
      return;
    }
    // The per-event mutex applies to every path that reaches the dispatch
    // body — including pending-retry replays, which previously skipped the
    // lock check and could double-send pending channels against a
    // still-running pass. Only force (manual resend) bypasses the lock.
    if (!force && eventKey && inFlightDispatchKeys.has(eventKey)) {
      return;
    }
    const lockOwned = !eventKey || !inFlightDispatchKeys.has(eventKey);
    if (eventKey) {
      inFlightDispatchKeys.add(eventKey);
    }
    try {
      if (eventKey && !pendingRetriesHydrated) {
        const pendingOk = await rehydratePendingRetriesIfNeeded();
        if (!force && (disposed || !pendingOk)) {
          if (!pendingOk) {
            clearInMemorySeenForRetry(eventKey);
            onRetryableInFlight?.({ persistedPendingRetry: false });
          }
          return;
        }
      }
      // A persisted pending-retry record means this event still has undelivered
      // channels from an earlier pass (possibly before a reload): the replay
      // must get through even though the event is now "historical" and inside
      // the cooldown window — otherwise the pending channels would never be
      // re-sent and the retry opportunity would be lost.
      const persistedPending = eventKey ? pendingChannelDeliveries.get(eventKey) : null;
      const hasPendingRetryRecord = Boolean(
        persistedPending
        && persistedPending.channels instanceof Set
        && persistedPending.channels.size > 0
        && (typeof persistedPending.at !== "number" || nowMs - persistedPending.at <= PENDING_CHANNEL_RETRY_MAX_MS),
      );
      if (!force && !hasPendingRetryRecord && eventKey) {
        if (
          !dedupLedgerHydrated
          || !archiveShard1Hydrated
          || !archiveShard2Hydrated
          || !allowanceShard1Hydrated
          || !allowanceShard2Hydrated
        ) {
          const hydratedOk = await ensureDedupStateHydratedForDispatch();
          if (disposed || !leaseHeld || !hydratedOk) {
            if (!hydratedOk || (!disposed && !leaseHeld)) {
              clearInMemorySeenForRetry(eventKey);
              onRetryableInFlight?.({ persistedPendingRetry: false });
            }
            return;
          }
        }
        if (isDuplicateEvent(eventKey, eventTs, nowMs)) {
          return;
        }
      }
      const isUnheardCompEvent = Boolean(
        eventKey
        && (
          (typeof dedupLedger.keys[eventKey] === "number"
            && hasUnheardSoundCompensation(eventKey, dedupLedger.keys[eventKey]))
          || hasCompensatedReplayAllowance(eventKey, nowMs)
        ),
      );
      prunePendingChannelDeliveries(nowMs);
      const pendingRetry = hasPendingRetryRecord ? persistedPending : null;
      const isPendingRetry = Boolean(pendingRetry);

      // A replay that still has pending channels keeps the FIRST pass's
      // filter/cooldown decision: the event already passed cooldown once, and
      // re-evaluating it would block the retry inside the cooldown window.
      const cooldownKey = `${sessionId || "global"}::${eventKind}`;
      const cooldownTracked = !(isPendingRetry && pendingRetry.decision) && !isUnheardCompEvent;
      const hadPrevCooldown = cooldownTracked && cooldownMap.has(cooldownKey);
      const prevCooldownAt = hadPrevCooldown ? cooldownMap.get(cooldownKey) : undefined;
      const rollbackCooldown = () => {
        if (!cooldownTracked) return;
        if (cooldownMap.get(cooldownKey) !== nowMs) return;
        if (hadPrevCooldown) cooldownMap.set(cooldownKey, prevCooldownAt);
        else cooldownMap.delete(cooldownKey);
      };
      const decision = isPendingRetry && pendingRetry.decision
        ? pendingRetry.decision
        : evaluateFilterDecision({
          eventKind,
          sessionId,
          durationSec,
          nowMs,
          config: state.config,
          cooldownMap: isUnheardCompEvent ? new Map() : cooldownMap,
        });

      if (decision.skippedByDnd) {
        if (eventKey) markDedupKey(eventKey, nowMs, eventTs);
        await appendAudit({
          at: nowMs,
          kind: "filter",
          event: eventKind,
          target: "静默时段规则",
          status: "skipped",
          detail: decision.reason,
        });
        return;
      }
      if (!decision.allowWebhook && !decision.allowSound) {
        if (eventKey) markDedupKey(eventKey, nowMs, eventTs);
        return;
      }

      const resolvedSessionTitle = sessionTitle || (sessionId ? (sessionTitleCache.get(sessionId) || "") : "");
      const resolvedLabel = sessionLabel || sanitizeSessionLabel(sessionId, resolvedSessionTitle);
      const attemptedChannelIds = [];
      const webhookTasks = [];
      const tasks = [];

      const targetChannels = decision.allowWebhook
        ? state.config.channels.filter(ch => {
          if (!ch.enabled) return false;
          if (Array.isArray(ch.events) && ch.events.length > 0 && !ch.events.includes(eventKind)) return false;
          if (isPendingRetry && !pendingRetry.channels.has(ch.id)) return false;
          return true;
        })
        : [];

      // Write-ahead persistence + incremental per-channel flush: record pending
      // channels while this instance still holds a live token and lease, and
      // update the snapshot as each channel settles so a core-first disable,
      // token revocation, or lease expiry while another channel is in flight
      // never loses the still-pending channel or duplicates delivered ones.
      const remainingPendingIds = new Set(targetChannels.map(ch => ch.id));
      const deliveredAcrossPasses = new Set(
        pendingRetry?.delivered instanceof Set ? pendingRetry.delivered : [],
      );
      let walActive = false;

      if (targetChannels.length > 0) {
        if (eventKey) {
          const prevPending = pendingChannelDeliveries.get(eventKey);
          const walCommitted = await trackPendingChannelDelivery(eventKey, {
            channels: new Set(remainingPendingIds),
            delivered: new Set(deliveredAcrossPasses),
            decision,
            at: nowMs,
          }, nowMs);
          if (!walCommitted) {
            if (prevPending) pendingChannelDeliveries.set(eventKey, prevPending);
            else pendingChannelDeliveries.delete(eventKey);
            rollbackCooldown();
            clearInMemorySeenForRetry(eventKey);
            onRetryableInFlight?.({ persistedPendingRetry: false });
            return;
          }
          // If dispose arrived while awaiting the WAL commit, the pending
          // channels are already durably persisted for the next lease owner;
          // stop before sending any channel to prevent partial delivery.
          if (disposed) {
            return;
          }
          walActive = true;
        }
        for (const ch of targetChannels) {
          const p = sendToChannel(ch, {
            event: outboundEvent || eventKind,
            title,
            summary,
            sessionId,
            sessionLabel: resolvedLabel,
            timestamp: formatIsoTimestamp(nowMs),
            dedupeKey: eventKey ? `${ch.id}:${eventKey}` : "",
          }).then(res => {
            if (walActive && eventKey && res && typeof res === "object") {
              if (res.ok === true) {
                deliveredAcrossPasses.add(ch.id);
                remainingPendingIds.delete(ch.id);
                if (remainingPendingIds.size > 0) {
                  void trackPendingChannelDelivery(eventKey, {
                    channels: new Set(remainingPendingIds),
                    delivered: new Set(deliveredAcrossPasses),
                    decision,
                    at: nowMs,
                  }, nowMs);
                }
              } else if (!(res.inFlight === true && res.retryable === true)) {
                remainingPendingIds.delete(ch.id);
                if (remainingPendingIds.size > 0) {
                  void trackPendingChannelDelivery(eventKey, {
                    channels: new Set(remainingPendingIds),
                    delivered: new Set(deliveredAcrossPasses),
                    decision,
                    at: nowMs,
                  }, nowMs);
                }
              }
            }
            return res;
          });
          attemptedChannelIds.push(ch.id);
          webhookTasks.push(p);
          tasks.push(p);
        }
      }

      // Sound is fire-and-forget local playback with no retryable response;
      // a retry replay only covers the pending webhook channels.
      // For sound-only notifications (no webhook WAL), commit the dedup ledger
      // on ledgerPersistChain BEFORE playing sound so an abrupt exit right
      // after playback (even while archive shard 2 is blocked) never replays it.
      let preMarkedDedup = false;
      if (!isPendingRetry && decision.allowSound && decision.soundId && decision.soundId !== "none") {
        const vol = state.config.audio.masterVolume;
        if (vol > 0) {
          const label = resolveSoundLabel(decision.soundId);
          if (eventKey && webhookTasks.length === 0) {
            let prepared = null;
            try {
              prepared = await audioPlayer.prepare(decision.soundId, vol);
            } catch (err) {
              rollbackCooldown();
              if (disposed) return;
              clearInMemorySeenForRetry(eventKey);
              onRetryableInFlight?.({ persistedPendingRetry: false });
              await appendAudit({
                at: nowMs,
                kind: "sound",
                event: eventKind,
                target: `提示音 · ${label}`,
                status: "failed",
                detail: sanitizeErrorText(err),
              });
              return;
            }
            if (disposed || !prepared?.ready) {
              rollbackCooldown();
              if (!disposed) {
                clearInMemorySeenForRetry(eventKey);
                onRetryableInFlight?.({ persistedPendingRetry: false });
              }
              prepared?.cancel?.();
              return;
            }
            const compensatingUnheard = Boolean(
              eventKey
              && typeof dedupLedger.keys[eventKey] === "number"
              && hasUnheardSoundCompensation(eventKey, dedupLedger.keys[eventKey]),
            );
            const soundCommitMeta = await commitSoundDedupKey(eventKey, nowMs, eventTs);
            if (!soundCommitMeta.committed) {
              rollbackCooldown();
              if (!soundCommitMeta.alreadyDeduped) {
                clearInMemorySeenForRetry(eventKey);
                onRetryableInFlight?.({ persistedPendingRetry: false });
              }
              prepared.cancel();
              return;
            }
            const rollbackHadKey = compensatingUnheard ? false : soundCommitMeta.hadKey;
            const rollbackPrevKeyTs = compensatingUnheard ? undefined : soundCommitMeta.prevKeyTs;
            preMarkedDedup = true;
            let mustPlayUnrollable = Boolean(soundCommitMeta.unrollableDispose);
            if (disposed && !mustPlayUnrollable) {
              const rolledBack = await rollbackSoundDedupKey(eventKey, rollbackHadKey, rollbackPrevKeyTs);
              if (rolledBack) {
                rollbackCooldown();
                clearInMemorySeenForRetry(eventKey);
                consumeUnheardSoundCompensation(eventKey);
                prepared.cancel();
                return;
              }
              mustPlayUnrollable = true;
            }
            tasks.push(
              prepared.play({
                trackDrain: true,
                cancelOnDispose: !mustPlayUnrollable,
                onDisposeRollback: () => rollbackSoundDedupKey(eventKey, rollbackHadKey, rollbackPrevKeyTs),
              }).then(
                async res => {
                  if (res?.abortedOnDispose) {
                    const rolledBack = res.rolledBackOnDispose
                      ? true
                      : await rollbackSoundDedupKey(eventKey, rollbackHadKey, rollbackPrevKeyTs);
                    if (rolledBack) {
                      consumeUnheardSoundCompensation(eventKey);
                    } else if (soundCommitMeta.recordTs) {
                      await consumeCompensatedReplayAllowance(eventKey, false);
                      recordUnheardSoundCompensation(eventKey, soundCommitMeta.recordTs);
                    }
                    finalizeSoundDedupKey(eventKey);
                    return;
                  }
                  await consumeCompensatedReplayAllowance(eventKey, true);
                  consumeUnheardSoundCompensation(eventKey);
                  finalizeSoundDedupKey(eventKey);
                  return appendAudit({
                    at: nowMs,
                    kind: "sound",
                    event: eventKind,
                    target: `提示音 · ${res?.label || label}`,
                    status: "ok",
                    detail: `音量 ${vol}%`,
                  });
                },
                async err => {
                  if (err?.unheardDuringDispose || (disposed && err?.code === "PLAY_START_TIMEOUT")) {
                    const rolledBack = await rollbackSoundDedupKey(eventKey, rollbackHadKey, rollbackPrevKeyTs);
                    if (rolledBack) {
                      consumeUnheardSoundCompensation(eventKey);
                    } else if (soundCommitMeta.recordTs) {
                      await consumeCompensatedReplayAllowance(eventKey, false);
                      recordUnheardSoundCompensation(eventKey, soundCommitMeta.recordTs);
                    }
                  } else {
                    await consumeCompensatedReplayAllowance(eventKey, true);
                  }
                  finalizeSoundDedupKey(eventKey);
                  return appendAudit({
                    at: nowMs,
                    kind: "sound",
                    event: eventKind,
                    target: `提示音 · ${label}`,
                    status: "failed",
                    detail: sanitizeErrorText(err),
                  });
                },
              ),
            );
          } else {
            tasks.push(
              audioPlayer.play(decision.soundId, vol, { trackDrain: true }).then(
                res => {
                  if (res?.abortedOnDispose || !res?.played) return;
                  return appendAudit({
                    at: nowMs,
                    kind: "sound",
                    event: eventKind,
                    target: `提示音 · ${res?.label || label}`,
                    status: "ok",
                    detail: `音量 ${vol}%`,
                  });
                },
                err => appendAudit({
                  at: nowMs,
                  kind: "sound",
                  event: eventKind,
                  target: `提示音 · ${label}`,
                  status: "failed",
                  detail: sanitizeErrorText(err),
                }),
              ),
            );
          }
        }
      }

      const webhookResults = webhookTasks.length > 0 ? await Promise.allSettled(webhookTasks) : [];
      if (tasks.length > webhookTasks.length) {
        await Promise.allSettled(tasks);
      }
      const deliveredChannelIds = new Set();
      const retryableChannelIds = new Set();
      webhookResults.forEach((r, i) => {
        const channelId = attemptedChannelIds[i];
        if (!channelId || r.status !== "fulfilled" || !r.value) return;
        const v = r.value;
        if (v.ok === true) deliveredChannelIds.add(channelId);
        else if (v.ok === false && v.inFlight === true && v.retryable === true) retryableChannelIds.add(channelId);
      });

      if (eventKey) {
        if (retryableChannelIds.size > 0) {
          for (const cid of deliveredChannelIds) deliveredAcrossPasses.add(cid);
          trackPendingChannelDelivery(eventKey, {
            channels: new Set([...retryableChannelIds]),
            delivered: new Set(deliveredAcrossPasses),
            decision,
            at: nowMs,
          }, nowMs);
          clearInMemorySeenForRetry(eventKey);
          if (typeof onRetryableInFlight === "function") {
            onRetryableInFlight({ persistedPendingRetry: true });
          }
        } else {
          if (!preMarkedDedup) {
            await markDedupKey(eventKey, nowMs, eventTs);
          }
          dropPendingChannelDelivery(eventKey);
        }
      } else if (retryableChannelIds.size > 0 && typeof onRetryableInFlight === "function") {
        onRetryableInFlight({ persistedPendingRetry: false });
      }
    } finally {
      if (eventKey && lockOwned) {
        inFlightDispatchKeys.delete(eventKey);
      }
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

  function recordSeenLimited(set, value, max = 200) {
    if (!value) return true;
    if (set.has(value)) return false;
    set.add(value);
    if (set.size > max) {
      const first = set.values().next().value;
      if (first !== undefined) set.delete(first);
    }
    return true;
  }

  function emitQuotaRecovered({
    title,
    summary,
    sessionId = "",
    sessionTitle = "",
    eventKey = "",
    nowMs = Date.now(),
    onClearSeen = null,
    onRetryableInFlight = null,
  }) {
    const dedupKey = sessionId || "global";
    const resolvedRecoveryKey = eventKey || `quota_recovered:${dedupKey}:${nowMs}`;
    const isPendingOrCompRetry = Boolean(
      eventKey
      && (
        hasPendingRetryForKey(eventKey, nowMs)
        || hasCompensatedReplayAllowance(eventKey, nowMs)
        || (typeof dedupLedger.keys[eventKey] === "number"
          && hasUnheardSoundCompensation(eventKey, dedupLedger.keys[eventKey]))
      ),
    );
    const prevRecent = recentRecoveryDispatches.get(dedupKey);
    if (!isPendingOrCompRetry && typeof prevRecent === "number" && nowMs - prevRecent < 3000) {
      return;
    }
    if (!isPendingOrCompRetry) {
      recentRecoveryDispatches.set(dedupKey, nowMs);
      if (recentRecoveryDispatches.size > 120) {
        for (const [k, ts] of recentRecoveryDispatches.entries()) {
          if (nowMs - ts > 60000) recentRecoveryDispatches.delete(k);
        }
      }
    }
    const rollbackRecent = () => {
      if (isPendingOrCompRetry) return;
      if (recentRecoveryDispatches.get(dedupKey) === nowMs) {
        if (typeof prevRecent === "number") recentRecoveryDispatches.set(dedupKey, prevRecent);
        else recentRecoveryDispatches.delete(dedupKey);
      }
    };
    const rollbackSeenOnly = () => {
      rollbackRecent();
      onClearSeen?.();
    };
    rememberSeenCleaner(resolvedRecoveryKey, rollbackSeenOnly);
    void dispatchEvent("quota_recovered", {
      eventKey: resolvedRecoveryKey,
      title,
      summary,
      sessionId,
      sessionTitle,
      nowMs,
      onRetryableInFlight: info => {
        rollbackSeenOnly();
        onRetryableInFlight?.(info);
      },
    });
  }

  function handleActivityEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const type = String(raw.type || "").trim();
    const sessionId = String(raw.session_id || raw.sessionId || "").trim();
    const turnId = String(raw.turn_id || raw.turnId || "").trim();
    const payload = raw.payload && typeof raw.payload === "object" ? raw.payload : {};
    const nowMs = Date.now();

    if (type === "turn.started" && sessionId) {
      turnStartedAt.set(sessionId, { startedAt: nowMs, turnId });
      // A turn start only means a retry attempt is being made — it is NOT proof
      // of recovery. A 429 → retry → 429 cycle would otherwise announce a
      // recovery that never happened. Only an authoritative recovery.resumed
      // event or a successful turn.ended after the 429 may clear the marker.
      return;
    }

    if (type === "interaction.pending" && sessionId) {
      const interactionId = String(payload.interactionId || payload.interaction_id || "").trim();
      const status = String(payload.status || "").toLowerCase();
      if (status === "ended") {
        if (interactionId) seenInteractions.delete(interactionId);
        return;
      }
      const toolName = typeof payload.toolName === "string" && payload.toolName.trim()
        ? payload.toolName.trim()
        : "";
      const kind = typeof payload.kind === "string" && payload.kind.trim() ? payload.kind.trim() : "";
      const eventTs = stableEventTimestampMs(raw, payload);
      const approvalEventKey = `approval:${sessionId}:${interactionId || (eventTs || nowMs)}`;
      const bypassSeenForComp = Boolean(
        !pendingRetriesHydrated
        || hasPendingRetryForKey(approvalEventKey, nowMs)
        || (typeof dedupLedger.keys[approvalEventKey] === "number"
          && hasUnheardSoundCompensation(approvalEventKey, dedupLedger.keys[approvalEventKey]))
        || hasCompensatedReplayAllowance(approvalEventKey, nowMs),
      );
      if (interactionId && !recordSeenLimited(seenInteractions, interactionId) && !bypassSeenForComp) {
        return;
      }
      if (interactionId) {
        rememberSeenCleaner(approvalEventKey, () => { seenInteractions.delete(interactionId); });
      }
      const minimal = buildMinimalApprovalNotification({
        sessionId,
        sessionTitle: sessionTitleCache.get(sessionId) || "",
        pendingCount: 1,
        toolCategory: kind,
      });
      void dispatchEvent("approval_needed", {
        eventKey: approvalEventKey,
        eventTs,
        outboundEvent: "approval_pending",
        title: minimal.title,
        summary: minimal.summary,
        sessionLabel: minimal.sessionLabel,
        sessionId,
        nowMs,
      });
      return;
    }

    if (type === "interaction.ended") {
      const interactionId = String(payload.interactionId || payload.interaction_id || "").trim();
      if (interactionId) seenInteractions.delete(interactionId);
      return;
    }

    if (type === "turn.ended" && sessionId) {
      const turnKey = turnId ? `${sessionId}:${turnId}` : "";
      const stateTextPre = String(payload.state || "").toLowerCase();
      const errorCodePre = payload.errorCode ?? payload.error_code ?? payload.code;
      const stableTsPre = stableEventTimestampMs(raw, payload);
      const streamIdentityPre = eventStreamIdentityOf(raw) || eventStreamIdentityOf(payload);
      const turnOutcomePre = (stateTextPre === "failed" || (errorCodePre !== undefined && errorCodePre !== null && String(errorCodePre) !== ""))
        ? "failed"
        : "completed";
      const turnEventKeyPre = buildTurnEventKey(sessionId, turnId, turnOutcomePre, stableTsPre, streamIdentityPre);
      const recoveryEventKeyPre = turnOutcomePre === "completed" && turnEventKeyPre ? `${turnEventKeyPre}:recovery` : "";
      const hasTurnCompForKey = key => Boolean(
        key
        && (
          (typeof dedupLedger.keys[key] === "number"
            && hasUnheardSoundCompensation(key, dedupLedger.keys[key]))
          || hasCompensatedReplayAllowance(key, nowMs)
        ),
      );
      const bypassTurnSeenForComp = !pendingRetriesHydrated
        || hasTurnCompForKey(turnEventKeyPre)
        || hasTurnCompForKey(recoveryEventKeyPre)
        || hasPendingRetryForKey(turnEventKeyPre, nowMs)
        || hasPendingRetryForKey(recoveryEventKeyPre, nowMs);
      if (turnKey && !recordSeenLimited(seenEndedTurns, turnKey) && !bypassTurnSeenForComp) {
        return;
      }
      const startRec = turnStartedAt.get(sessionId);
      turnStartedAt.delete(sessionId);
      const restoreTurnAttempt = () => {
        if (turnKey) seenEndedTurns.delete(turnKey);
        if (startRec && !turnStartedAt.has(sessionId)) {
          turnStartedAt.set(sessionId, startRec);
        }
      };
      if (turnEventKeyPre) {
        rememberSeenCleaner(turnEventKeyPre, restoreTurnAttempt);
        if (turnKey) {
          rememberSeenCleaner(`${turnEventKeyPre}:recovery`, () => { seenEndedTurns.delete(turnKey); });
        }
      }
      const rawDurSec = payload.durationSec ?? payload.duration_sec;
      const rawDurMs = payload.durationMs ?? payload.duration_ms;
      const payloadDurSec = rawDurSec !== undefined && rawDurSec !== null && Number.isFinite(Number(rawDurSec))
        ? Math.max(0, Math.round(Number(rawDurSec)))
        : (rawDurMs !== undefined && rawDurMs !== null && Number.isFinite(Number(rawDurMs))
          ? Math.max(0, Math.round(Number(rawDurMs) / 1000))
          : null);
      const durationSec = startRec
        ? Math.max(0, Math.round((nowMs - startRec.startedAt) / 1000))
        : payloadDurSec;
      const stateText = String(payload.state || "").toLowerCase();
      const errorCode = payload.errorCode ?? payload.error_code ?? payload.code;
      const stableTs = stableEventTimestampMs(raw, payload);
      const streamIdentity = eventStreamIdentityOf(raw) || eventStreamIdentityOf(payload);

      if (stateText === "failed" || (errorCode !== undefined && errorCode !== null && String(errorCode) !== "")) {
        if (isQuotaErrorCode(errorCode)) {
          markSessionQuotaBlocked(sessionId, nowMs);
        }
        const codePart = errorCode !== undefined && errorCode !== null && String(errorCode) !== ""
          ? `错误码 ${errorCode}`
          : "执行失败";
        void dispatchEvent("turn_error", {
          eventKey: buildTurnEventKey(sessionId, turnId, "failed", stableTs, streamIdentity),
          title: "会话回合异常中断",
          summary: `${codePart}${durationSec !== null ? `，已耗时 ${formatDurationSec(durationSec)}` : ""}。`,
          sessionId,
          durationSec,
          nowMs,
          onRetryableInFlight: restoreTurnAttempt,
        });
        return;
      }

      const recoveryBaseKey = buildTurnEventKey(sessionId, turnId, "completed", stableTs, streamIdentity);
      const recoveryEventKey = recoveryBaseKey ? `${recoveryBaseKey}:recovery` : "";
      const dispatchTurnRecovery = dispatchNowMs => {
        const hasPendingRecoveryRetry = hasPendingRetryForKey(recoveryEventKey, dispatchNowMs);
        const hasCompensatedRecovery = hasTurnCompForKey(recoveryEventKey);
        const isReplayOfExistingRecovery = hasPendingRecoveryRetry || hasCompensatedRecovery;
        if (isReplayOfExistingRecovery) {
          if (inFlightDispatchKeys.has(recoveryEventKey)) return;
          emitQuotaRecovered({
            eventKey: recoveryEventKey,
            title: "429 额度已恢复并继续执行",
            summary: "此前触发 429 限流的会话已成功完成一个回合，额度恢复确认。",
            sessionId,
            nowMs: dispatchNowMs,
            onClearSeen: () => {
              if (turnKey) seenEndedTurns.delete(turnKey);
            },
            onRetryableInFlight: () => {
              if (turnKey) seenEndedTurns.delete(turnKey);
            },
          });
          return;
        }
        if (hasRecordedDedupKey(recoveryEventKey)) {
          return;
        }
        if (quotaBlockedSessions.has(sessionId)) {
          const { prev: prevBlocked, clearedEpoch } = clearSessionQuotaBlocked(sessionId);
          emitQuotaRecovered({
            eventKey: recoveryEventKey,
            title: "429 额度已恢复并继续执行",
            summary: "此前触发 429 限流的会话已成功完成一个回合，额度恢复确认。",
            sessionId,
            nowMs: dispatchNowMs,
            onClearSeen: () => {
              if (turnKey) seenEndedTurns.delete(turnKey);
            },
            onRetryableInFlight: info => {
              if (turnKey) seenEndedTurns.delete(turnKey);
              if (!info?.persistedPendingRetry) {
                restoreSessionQuotaBlockedIfCurrent(sessionId, prevBlocked, clearedEpoch);
              }
            },
          });
        }
      };
      if (!pendingRetriesHydrated && recoveryEventKey) {
        if (!pendingRecoveryRehydrating.has(recoveryEventKey)) {
          pendingRecoveryRehydrating.add(recoveryEventKey);
          void rehydratePendingRetriesIfNeeded().then(ok => {
            pendingRecoveryRehydrating.delete(recoveryEventKey);
            if (disposed) return;
            if (!ok) {
              if (turnKey) seenEndedTurns.delete(turnKey);
              return;
            }
            dispatchTurnRecovery(Date.now());
          });
        }
      } else {
        dispatchTurnRecovery(nowMs);
      }
      void dispatchEvent("turn_completed", {
        eventKey: buildTurnEventKey(sessionId, turnId, "completed", stableTs, streamIdentity),
        title: "长任务回合已完成",
        summary: durationSec !== null
          ? `本轮任务已完成，耗时 ${formatDurationSec(durationSec)}。`
          : "主回合已完成。",
        sessionId,
        durationSec,
        nowMs,
        onRetryableInFlight: restoreTurnAttempt,
      });
      return;
    }

    if (type === "turns.failed" && sessionId) {
      const code = payload.code ?? payload.errorCode;
      if (isQuotaErrorCode(code)) {
        markSessionQuotaBlocked(sessionId, nowMs);
      }
      void dispatchEvent("turn_error", {
        eventKey: buildRequestErrorKey(
          sessionId,
          payload.requestId ?? payload.request_id,
          turnId,
          payload.statusCode ?? payload.status_code,
          code,
          stableEventTimestampMs(raw, payload),
          eventStreamIdentityOf(raw) || eventStreamIdentityOf(payload),
        ),
        title: "会话回合请求失败",
        summary: code !== undefined ? `接口返回异常代码 ${code}，回合已中断。` : "回合请求失败中断。",
        sessionId,
        nowMs,
      });
    }
  }

  // Read-only recovery bookkeeping: the WAITING map only mirrors what the
  // snapshot shows so the UI/log can stay informed. A disappearing WAITING entry
  // is NOT treated as "resumed" — the user may have cancelled it. Only an
  // explicit recovery.resumed event (from the recovery bus) triggers a push.
  function handleRecoverySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== "object") return;
    const entries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
    const nextWaiting = new Map();

    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      const id = String(entry.id || "").trim();
      if (!id) continue;
      const status = String(entry.status || "").toUpperCase();
      if (status !== "WAITING") continue;
      nextWaiting.set(id, {
        id,
        title: String(entry.title || id).trim(),
        kind: String(entry.kind || "session").trim(),
        note: String(entry.note || "").trim(),
      });
    }

    recoveryWaitingMap = nextWaiting;
    recoveryBaselineReady = true;
  }

  const recentKeylessRecovery = new Map();
  const KEYLESS_RECOVERY_THROTTLE_MS = 3000;

  function handleRecoveryEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const type = String(raw.type || "").trim();
    if (type !== "recovery.resumed") return;
    const sessionId = String(raw.sessionId || raw.session_id || "").trim();
    const mode = String(raw.mode || "").trim();
    const resumedId = String(raw.eventId ?? raw.event_id ?? raw.id ?? "").trim();
    const bootId = String(raw._bootId ?? raw.bootId ?? "").trim();
    const rawSeq = String(raw._seq ?? raw.seq ?? raw.sequence ?? raw.resumedSeq ?? "").trim();
    const bootScopedSeq = bootId && rawSeq ? `${bootId}:${rawSeq}` : "";
    const eventTs = stableEventTimestampMs(raw, raw.payload && typeof raw.payload === "object" ? raw.payload : null);
    const eventKey = buildRecoveryEventKey(resumedId, bootScopedSeq, eventTs, sessionId);
    const nowMs = Date.now();
    // Only the replay-dedupe ledger marks the key here (dispatchEvent consults
    // it right after); do not write the delivery key yet — dispatchEvent owns
    // marking the delivery itself.
    if (
      eventKey
      && typeof dedupLedger.keys[eventKey] === "number"
      && !hasUnheardSoundCompensation(eventKey, dedupLedger.keys[eventKey])
    ) return;
    const keylessSlot = !eventKey ? `${sessionId || "global"}:${mode || "default"}` : "";
    if (keylessSlot) {
      const lastAt = recentKeylessRecovery.get(keylessSlot);
      if (typeof lastAt === "number" && nowMs - lastAt < KEYLESS_RECOVERY_THROTTLE_MS) {
        return;
      }
      recentKeylessRecovery.set(keylessSlot, nowMs);
      if (recentKeylessRecovery.size > 120) {
        for (const [k, ts] of recentKeylessRecovery.entries()) {
          if (nowMs - ts > 60000) recentKeylessRecovery.delete(k);
        }
      }
    }
    const dispatchAuthoritativeRecovery = dispatchNowMs => {
      const isReplayOfExistingRecovery = Boolean(
        eventKey
        && (
          hasPendingRetryForKey(eventKey, dispatchNowMs)
          || hasCompensatedReplayAllowance(eventKey, dispatchNowMs)
          || (typeof dedupLedger.keys[eventKey] === "number"
            && hasUnheardSoundCompensation(eventKey, dedupLedger.keys[eventKey]))
        ),
      );
      const { prev: prevQuotaBlocked, clearedEpoch: recoveryClearedEpoch } = sessionId && !isReplayOfExistingRecovery
        ? clearSessionQuotaBlocked(sessionId)
        : { prev: undefined, clearedEpoch: 0 };
      if (sessionId && !isReplayOfExistingRecovery) {
        recoveryWaitingMap.delete(`session:${sessionId}`);
        recoveryWaitingMap.delete(`planner:${sessionId}`);
      }
      void dispatchEvent("quota_recovered", {
        eventKey,
        eventTs,
        title: "429 额度恢复并已自动续跑",
        summary: mode === "continue"
          ? "检测到额度恢复，已通过原生续跑继续未完成回合。"
          : "检测到额度恢复，已触发自动续跑。",
        sessionId,
        nowMs: dispatchNowMs,
        onRetryableInFlight: info => {
          if (keylessSlot) recentKeylessRecovery.delete(keylessSlot);
          if (!info?.persistedPendingRetry) {
            restoreSessionQuotaBlockedIfCurrent(sessionId, prevQuotaBlocked, recoveryClearedEpoch);
          }
        },
      });
    };
    if (eventKey && !pendingRetriesHydrated) {
      if (!pendingRecoveryRehydrating.has(eventKey)) {
        pendingRecoveryRehydrating.add(eventKey);
        void rehydratePendingRetriesIfNeeded().then(ok => {
          pendingRecoveryRehydrating.delete(eventKey);
          if (disposed || !ok) return;
          if (!inFlightDispatchKeys.has(eventKey)) {
            dispatchAuthoritativeRecovery(Date.now());
          }
        });
      }
      return;
    }
    dispatchAuthoritativeRecovery(nowMs);
  }

  function handleAutomationEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    // Automation events carry no explicit resume receipt of their own; refresh
    // the read-only WAITING mirror and let the recovery bus decide about pushes.
    if (raw.recovery && typeof raw.recovery === "object") {
      handleRecoverySnapshot(raw.recovery);
      return;
    }
    void pollRecoveryState();
  }

  function handleSessionEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const session = raw.session && typeof raw.session === "object" ? raw.session : null;
    if (session) rememberSessionMeta(session);
    const sid = String(session?.id || raw.sessionId || raw.session_id || activeSessionId || "").trim();
    const title = String(session?.title || (sid ? sessionTitleCache.get(sid) : "") || "").trim();
    const nowMs = Date.now();

    if (Array.isArray(raw.approvals)) {
      for (const appr of raw.approvals) {
        const apprId = String(appr?.id || "").trim();
        if (!apprId) continue;
        const apprKey = `approval:${sid}:${apprId}`;
        const bypassApprSeen = Boolean(
          !pendingRetriesHydrated
          || hasPendingRetryForKey(apprKey, nowMs)
          || (typeof dedupLedger.keys[apprKey] === "number"
            && hasUnheardSoundCompensation(apprKey, dedupLedger.keys[apprKey]))
          || hasCompensatedReplayAllowance(apprKey, nowMs),
        );
        if (!recordSeenLimited(seenInteractions, apprId) && !bypassApprSeen) continue;
        rememberSeenCleaner(apprKey, () => { seenInteractions.delete(apprId); });
        const minimal = buildMinimalApprovalNotification({
          sessionId: sid,
          sessionTitle: title,
          pendingCount: raw.approvals.length,
        });
        void dispatchEvent("approval_needed", {
          eventKey: `approval:${sid}:${apprId}`,
          outboundEvent: "approval_pending",
          title: minimal.title,
          summary: minimal.summary,
          sessionLabel: minimal.sessionLabel,
          sessionId: sid,
          nowMs,
        });
      }
    }

    if (Array.isArray(raw.turns) && raw.turns.length > 0 && sid) {
      const lastTurn = raw.turns[raw.turns.length - 1];
      if (lastTurn?.error?.statusCode === 429 || isQuotaErrorCode(lastTurn?.error?.code)) {
        markSessionQuotaBlocked(sid, nowMs);
      }
    }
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

  async function pollRecoveryState() {
    if (disposed || !ctx?.core?.request) return;
    try {
      const snapshot = await ctx.core.request("recovery.get");
      if (disposed) return;
      handleRecoverySnapshot(snapshot);
    } catch {
      // recovery.get optional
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
      state.channelDraft = normalizeChannel(channel, vaultStatus.channels?.[channel.id]);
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
        state.channelFormError = `保存失败：${sanitizeErrorText(err)}`;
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
      setNotice("error", `保存渠道状态失败：${sanitizeErrorText(err)}`);
    }
  }

  async function deleteChannel(channelId) {
    if (disposed) return;
    const target = state.config.channels.find(ch => ch.id === channelId);
    if (state.vaultLoaded && state.vaultUnlocked) {
      try {
        await coreRequest("notify.channel.delete", { channelId });
        if (disposed) return;
        delete vaultStatus.channels[channelId];
      } catch (err) {
        setNotice("error", `删除渠道凭据失败：${sanitizeErrorText(err)}`);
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
      setNotice("error", `删除渠道失败：${sanitizeErrorText(err)}`);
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
      setNotice("error", `保存事件规则失败：${sanitizeErrorText(err)}`);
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
      setNotice("error", `保存规则失败：${sanitizeErrorText(err)}`);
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

  const onLateUnheardCompensation = () => {
    if (!disposed && leaseHeld) {
      void reconcilePendingUnheardCompensations();
    }
  };

  async function init() {
    await Promise.all([loadConfig(), loadAuditLog(), refreshBlobs()]);
    if (disposed) return;

    if (!backgroundMonitoring) return;
    unheardCompensationListeners.add(onLateUnheardCompensation);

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
        ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${sanitizeErrorText(err)}`);
      }

      try {
        await ctx.commands.register(COMMAND_TEST, {
          title: "发送测试 Webhook 推送",
          run: () => testAllEnabledChannels(),
        });
        registeredCommands.push(COMMAND_TEST);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_TEST} 失败：${sanitizeErrorText(err)}`);
      }
    }

    syncActiveSessionSubscription(getActiveSessionId(ctx));
    globalThis.addEventListener?.("ekd:active-session", onActiveSessionWindowEvent);

    void pollSessionsMetadata();
    void pollRecoveryState();
    void refreshVaultStatus();

    lastDndActive = state.config.filters.dndEnabled
      && isWithinDndWindow(new Date(), state.config.filters.dndStart, state.config.filters.dndEnd);

    if (!backgroundMonitoring) {
      // Settings surface renders config UI only when the live controller already
      // consumes events; a standalone instance never starts a second consumer.
      return;
    }

    const acquired = await tryAcquireConsumerLease();
    if (!acquired) {
      ctx.log?.("info", "另一个窗口的推送消费者持有事件租约，本实例挂载待命定时器，待租约释放后自动接管。");
    }

    // Lease heartbeat runs in every backgroundMonitoring instance: holders
    // renew, losers re-attempt acquisition periodically and take over as soon
    // as the primary window exits (lease released or expired).
    leaseHeartbeatTimer = setInterval(() => {
      if (disposed) return;
      void leaseAcquisitionTick();
    }, LEASE_HEARTBEAT_MS);

    // The persisted dedup set must be resident before the first event lands:
    // the pump replays from cursor 0 after a reload, and a race here would let
    // an already-delivered historical event through again. Unfinished per-
    // channel retry records hydrate alongside it so a reload never loses a
    // pending inFlight retry.
    await Promise.all([loadDedupLedger(), loadPendingChannelDeliveries(), loadConsumerWatermark()]);
    if (!disposed && leaseHeld) {
      await migrateLegacyCompensatedAllowancesIfNeeded();
      await reconcilePendingUnheardCompensations();
      await persistInitialConsumerWatermarkIfNeeded();
      if (!disposed && leaseHeld) {
        startEventConsumer();
      }
    }

    recoveryPollTimer = setInterval(() => {
      if (!disposed) {
        const curDnd = state.config.filters.dndEnabled
          && isWithinDndWindow(new Date(), state.config.filters.dndStart, state.config.filters.dndEnd);
        if (curDnd !== lastDndActive) {
          lastDndActive = curDnd;
          bump("header", "rules");
        }
        void pollRecoveryState();
        void pollSessionsMetadata();
        void refreshVaultStatus();
      }
    }, RECOVERY_POLL_MS);
  }

  // One lease heartbeat/acquisition tick: while the lease is held it is
  // renewed; when it is not, the instance re-attempts acquisition and mounts
  // the event subscriptions on success. Idempotent — repeated ticks while
  // held are just renewals, and losing the lease unmounts subscriptions
  // without tearing down the retry loop (until dispose()).
  let leaseTickInFlight = false;

  async function leaseAcquisitionTick() {
    if (disposed || leaseTickInFlight) return;
    leaseTickInFlight = true;
    try {
      if (leaseHeld) {
        const renewed = await renewConsumerLease();
        if (!renewed && !disposed) {
          ctx.log?.("warn", "事件租约续期失败（可能已被其他窗口接管），卸载事件订阅并继续尝试抢回。");
          leaseHeld = false;
          stopEventConsumer();
        } else if (renewed && !disposed && !eventConsumerStarted) {
          await Promise.all([loadDedupLedger(), loadPendingChannelDeliveries(), loadConsumerWatermark()]);
          if (!disposed && leaseHeld) {
            await migrateLegacyCompensatedAllowancesIfNeeded();
            await reconcilePendingUnheardCompensations();
            await persistInitialConsumerWatermarkIfNeeded();
            if (!disposed && leaseHeld) {
              startEventConsumer();
            }
          }
        }
        return;
      }
      const acquired = await tryAcquireConsumerLease();
      if (disposed || !acquired) return;
      ctx.log?.("info", "已成功接管推送事件租约，开始消费事件流。");
      await Promise.all([loadDedupLedger(), loadPendingChannelDeliveries(), loadConsumerWatermark()]);
      if (!disposed && leaseHeld) {
        await migrateLegacyCompensatedAllowancesIfNeeded();
        await reconcilePendingUnheardCompensations();
        await persistInitialConsumerWatermarkIfNeeded();
        if (!disposed && leaseHeld) {
          startEventConsumer();
        }
      }
    } finally {
      leaseTickInFlight = false;
    }
  }

  let eventConsumerStarted = false;

  function startEventConsumer() {
    if (disposed || !leaseHeld) return;
    if (eventConsumerStarted) return;
    eventConsumerStarted = true;
    subscriptions.push(safeSubscribe(ctx, "activity", handleActivityEvent));
    subscriptions.push(safeSubscribe(ctx, "recovery", handleRecoveryEvent));
    subscriptions.push(safeSubscribe(ctx, "automation", handleAutomationEvent));
  }

  function stopEventConsumer() {
    if (!eventConsumerStarted) return;
    eventConsumerStarted = false;
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
  }

  let disposePromise = null;

  function dispose() {
    if (disposed) return disposePromise || Promise.resolve();
    disposed = true;
    unheardCompensationListeners.delete(onLateUnheardCompensation);
    if (getLiveController() === controller) {
      setLiveController(null);
    }
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    if (recoveryPollTimer) {
      clearInterval(recoveryPollTimer);
      recoveryPollTimer = null;
    }
    if (leaseHeartbeatTimer) {
      clearInterval(leaseHeartbeatTimer);
      leaseHeartbeatTimer = null;
    }
    stopEventConsumer();
    // Keep renewing the consumer lease while draining in-flight dispatches and
    // pending-retry / dedup writes (a webhook request may take up to 30s, longer
    // than the 15s lease TTL), then stop renewing and release the lease.
    drainingForDispose = true;
    audioPlayer.beginDispose();
    let drainRenewInFlight = null;
    const triggerDrainRenew = () => {
      if (!drainingForDispose || !leaseHeld) return;
      const prev = drainRenewInFlight || Promise.resolve();
      drainRenewInFlight = prev.then(() => {
        if (!drainingForDispose || !leaseHeld) return;
        return renewConsumerLease().catch(() => false);
      });
    };
    const drainRenewTimer = leaseHeld
      ? setInterval(triggerDrainRenew, LEASE_HEARTBEAT_MS)
      : null;
    if (leaseHeld && activeDispatchPromises.size > 0) {
      triggerDrainRenew();
    }
    disposePromise = (async () => {
      try {
        while (activeDispatchPromises.size > 0 || audioPlayer.hasActiveCommittedPlays()) {
          if (activeDispatchPromises.size > 0) {
            await Promise.allSettled(Array.from(activeDispatchPromises));
          }
          if (audioPlayer.hasActiveCommittedPlays()) {
            await audioPlayer.waitForCommittedPlays();
          }
        }
        await Promise.allSettled([
          pendingPersistChain.catch(() => {}),
          ledgerPersistChain.catch(() => {}),
          archivePersistChain.catch(() => {}),
        ]);
      } finally {
        audioPlayer.dispose();
        drainingForDispose = false;
        if (drainRenewTimer) clearInterval(drainRenewTimer);
        if (drainRenewInFlight) await drainRenewInFlight.catch(() => {});
        await releaseConsumerLease();
      }
    })();
    globalThis.removeEventListener?.("ekd:active-session", onActiveSessionWindowEvent);
    if (activeSessionSub) {
      try { activeSessionSub.dispose?.(); } catch {}
      activeSessionSub = null;
    }
    for (const sub of subscriptions.splice(0, subscriptions.length)) {
      try { sub?.dispose?.(); } catch {}
    }
    if (entryHandle) {
      const h = entryHandle;
      entryHandle = null;
      try { h.dispose?.(); } catch {}
    }
    if (activePanelHandle) {
      const h = activePanelHandle;
      activePanelHandle = null;
      try { h.dispose?.(); } catch {}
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
    if (activeDispatchPromises.size === 0 && !audioPlayer.hasActiveCommittedPlays()) {
      audioPlayer.dispose();
    }
    cooldownMap.clear();
    turnStartedAt.clear();
    seenInteractions.clear();
    seenEndedTurns.clear();
    inMemorySeenCleaners.clear();
    sessionTitleCache.clear();
    quotaBlockedSessions.clear();
    quotaBlockedEpoch.clear();
    droppedPendingRetriesThisSession.clear();
    pendingRecoveryRehydrating.clear();
    pendingRetriesHydrateInFlight = null;
    recentRecoveryDispatches.clear();
    recoveryWaitingMap.clear();
    state.testResults.clear();
    return disposePromise;
  }

  const controller = {
    init,
    dispose,
    renderSurface,
    openPanel,
    testAllEnabledChannels,
    dispatchEvent,
    state,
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
