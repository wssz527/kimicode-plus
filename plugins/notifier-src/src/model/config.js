import { EVENT_TYPES, EVENT_TYPE_MAP } from "./events.js";

const STORAGE_CONFIG_KEY = "notifier.config";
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
export const BARK_LEVELS = Object.freeze([
  { value: "", label: "默认" },
  { value: "active", label: "默认响铃（active）" },
  { value: "timeSensitive", label: "时效性通知（timeSensitive）" },
  { value: "passive", label: "静默收入通知栏" },
  { value: "critical", label: "重要警告（critical）" },
]);
const CHANNEL_TYPE_MAP = Object.freeze(
  Object.fromEntries(CHANNEL_TYPES.map(item => [item.id, item])),
);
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

const MAX_CHANNELS = 64;

export function normalizeConfig(raw) {
  const defaults = createDefaultConfig();
  const src = raw && typeof raw === "object" ? raw : {};
  const channels = Array.isArray(src.channels)
    ? src.channels.map(item => stripChannelSecrets(normalizeChannel(item)))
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

export { STORAGE_CONFIG_KEY, CHANNEL_TYPE_MAP, clampInt, normalizeHHMM, generateId, clearChannelCredentialFields, MAX_CHANNELS };

const CONFIG_BYTE_LIMIT = 28 * 1024;
const configEncoder = new TextEncoder();

export function configSnapshot(config, channels = config.channels) {
  const snapshot = { ...config, channels: channels.map(stripChannelSecrets) };
  const json = JSON.stringify(snapshot);
  if (configEncoder.encode(json).length >= CONFIG_BYTE_LIMIT) {
    throw new Error("通知配置超过 28 KiB，请缩短渠道名称或删除不再使用的渠道后重试。");
  }
  return JSON.parse(json);
}

export function wipeChannelDraft(draft) {
  if (!draft) return;
  for (const field of CHANNEL_CREDENTIAL_FIELDS) delete draft[field];
}
