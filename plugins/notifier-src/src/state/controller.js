import { COMMAND_OPEN, COMMAND_TEST } from "./commands.js";
import { BELL_ICON_PATH, formatBytes } from "../ui/dom.js";
import { createPanel } from "../ui/panel.js";
import { createChannelActions } from "./channels.js";
import { createAuditStore } from "./audit.js";
import { CHANNEL_TYPE_MAP, STORAGE_CONFIG_KEY, normalizeChannel, normalizeConfig, createDefaultConfig, configSnapshot, wipeChannelDraft, clampInt, normalizeHHMM } from "../model/config.js";
import { EVENT_TYPES, EVENT_REPLAY_GRACE_MS, eventStreamIdentityOf, buildMinimalApprovalNotification, buildTurnEventKey, buildRequestErrorKey, buildRecoveryEventKey, isQuotaErrorCode, sanitizeSessionLabel, stableEventTimestampMs, formatIsoTimestamp, formatDurationSec } from "../model/events.js";
import { cooldownKey, evaluateFilterDecision } from "../model/filter.js";
import { bytesToBase64, BUILTIN_SOUND_MAP, createAudioPlayer, DEFAULT_BLOB_QUOTA_BYTES, displayBlobName, MAX_BLOB_FILE_BYTES, readFileAsBytes, resolveAudioMime, sanitizeBlobFileName } from "../services/audio.js";
import { sanitizeErrorText, webhookDedupeKey } from "../services/delivery.js";
import { applyChannelSummary, channelCanSend } from "../services/vault.js";
import { LruMap } from "./lru.js";
import { updateStoredValue } from "../../../build/shared/storage.js";

const SEEN_EVENT_LIMIT = 1000;
const CONFIG_RETRY_DELAYS_MS = [150, 300, 600, 1200];
const CONFIG_LOAD_ERROR_TEXT = "读取已有设置失败，稍后会自动重试，恢复前不会覆盖旧规则。";
const CONFIG_UNLOADED_WRITE_ERROR = "还没读到原有设置，暂不能覆盖保存";
const FILTER_DRAFT_KEYS = ["minTurnDurationSec", "cooldownSec", "dndEnabled", "dndStart", "dndEnd", "dndAllowUrgent"];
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

function parseFiniteNumber(raw) {
  if (raw == null || typeof raw === "boolean") return null;
  if (typeof raw === "string" && !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function resolvePayloadDurationSec(payload) {
  for (const raw of [payload.durationSec, payload.duration_sec]) {
    const sec = parseFiniteNumber(raw);
    if (sec !== null) return Math.max(0, Math.round(sec));
  }
  for (const raw of [payload.durationMs, payload.duration_ms]) {
    const ms = parseFiniteNumber(raw);
    if (ms !== null) return Math.max(0, Math.round(ms / 1000));
  }
  return null;
}

function resolveInteractionKind(rawKind) {
  if (rawKind === undefined || rawKind === null) return "";
  if (typeof rawKind !== "string") return null;
  const kind = rawKind.trim().toLowerCase();
  if (!kind) return "";
  if (kind === "approval" || kind === "question") return kind;
  return null;
}

function isEndedInteraction(record) {
  return String(record?.status ?? "").trim().toLowerCase() === "ended";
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
function createNotifierController(ctx, { backgroundMonitoring = true, onDispose } = {}) {
  let disposed = false;
  let noticeTimer = null;
  let activeSessionSub = null;
  let activeSessionId = getActiveSessionId(ctx);
  let activePanelHandle = null;
  let entryHandle = null;
  const subscriptions = [];
  const registeredCommands = [];
  const surfaces = new Set();
  const audioPlayer = createAudioPlayer(ctx);
  const cooldownMap = new LruMap(1024);
  const turnStartedAt = new LruMap(SEEN_EVENT_LIMIT);
  const seenEventKeys = new LruMap(SEEN_EVENT_LIMIT);
  const sessionTitleCache = new LruMap(SEEN_EVENT_LIMIT);
  const quotaBlockedSessions = new LruMap(SEEN_EVENT_LIMIT);
  const recentFallbackRecoveries = new LruMap(SEEN_EVENT_LIMIT);
  let vaultRefresh;
  let vaultChannelSummaries = null;
  let configWrites = Promise.resolve();
  let committedConfig = ctx?.storage?.get ? null : createDefaultConfig();
  let configLoaded = !ctx?.storage?.get;
  let configLoadNotified = false;
  let configRetryIndex = 0;
  let configRetryTimer = null;
  let configLoadPromise = null;
  let configLoadSeq = 0;
  let configSavedVersion = 0;
  const pendingConfigChanges = [];
  const activatedAtMs = Date.now();
  const redact = str => ctx?.redact?.text ? ctx.redact.text(str) : str;
  const errorText = err => sanitizeErrorText(err, redact);

  const state = {
    config: createDefaultConfig(),
    auditLog: [],
    auditError: "",
    sending: 0,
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
    vaultError: false,
    versions: {
      header: 0,
      notice: 0,
      tabs: 0,
      channels: 0,
      vault: 0,
      rules: 0,
      sounds: 0,
      logs: 0,
    },
  };
  let filterDraftBase = { ...state.config.filters };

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

  function refreshVaultStatus() {
    if (vaultRefresh) return vaultRefresh;
    vaultRefresh = (async () => {
      try {
        const status = await coreRequest("notify.channel.status", {});
        if (disposed) return;
        state.vaultUnlocked = status?.unlocked === true;
        state.vaultLoaded = typeof status?.unlocked === "boolean";
        state.vaultError = !state.vaultLoaded;
        vaultChannelSummaries = state.vaultUnlocked ? (status.channels || null) : null;
        if (state.vaultUnlocked) {
          for (const channel of state.config.channels) {
            applyChannelSummary(channel, status.channels?.[channel.id]);
          }
          const draft = state.channelDraft;
          if (draft && draft.type === draft.originalType) applyChannelSummary(draft, status.channels?.[draft.id]);
        }
      } catch (err) {
        if (disposed) return;
        state.vaultLoaded = false;
        state.vaultError = true;
        state.vaultUnlocked = false;
        vaultChannelSummaries = null;
        ctx.log?.("warn", `读取凭据库渠道状态失败：${errorText(err)}`);
      } finally {
        vaultRefresh = undefined;
        if (!disposed) bump("vault");
      }
    })();
    return vaultRefresh;
  }

  function refreshVaultIfNeeded() {
    if (!state.channelDraft && state.config.channels.length === 0) return Promise.resolve();
    return refreshVaultStatus();
  }

  function applyVaultSummaries(config) {
    if (!state.vaultUnlocked || !vaultChannelSummaries) return;
    for (const channel of config.channels) {
      applyChannelSummary(channel, vaultChannelSummaries[channel.id]);
    }
  }

  function clearConfigRetry() {
    if (configRetryTimer) {
      clearTimeout(configRetryTimer);
      configRetryTimer = null;
    }
  }

  function clearConfigLoadFailure() {
    clearConfigRetry();
    configRetryIndex = 0;
    configLoadNotified = false;
    if (state.notice?.text === CONFIG_LOAD_ERROR_TEXT) {
      setNotice("", "");
    }
  }

  function scheduleConfigRetry() {
    if (disposed || configLoaded || configRetryTimer) return;
    if (configRetryIndex >= CONFIG_RETRY_DELAYS_MS.length) return;
    const delayMs = CONFIG_RETRY_DELAYS_MS[configRetryIndex];
    configRetryIndex += 1;
    configRetryTimer = setTimeout(() => {
      configRetryTimer = null;
      if (!disposed && !configLoaded) {
        void loadConfig();
      }
    }, delayMs);
  }

  function syncFilterDraftFromConfig(filters) {
    if (!state.filterDraft) {
      state.filterDraft = { ...filters };
    } else {
      const nextDraft = { ...state.filterDraft };
      for (const key of FILTER_DRAFT_KEYS) {
        if (nextDraft[key] === filterDraftBase[key]) {
          nextDraft[key] = filters[key];
        }
      }
      state.filterDraft = nextDraft;
    }
    filterDraftBase = { ...filters };
  }

  async function loadConfig() {
    if (disposed || !ctx?.storage?.get || configLoaded) return configLoaded;
    if (configLoadPromise) return configLoadPromise;
    clearConfigRetry();
    const reqSeq = ++configLoadSeq;
    const startSavedVersion = configSavedVersion;
    const task = (async () => {
      let rawConfig;
      try {
        rawConfig = await ctx.storage.get(STORAGE_CONFIG_KEY);
      } catch (err) {
        if (disposed) return false;
        ctx.log?.("warn", `读取通知配置失败：${errorText(err)}`);
        if (!configLoaded) {
          if (!configLoadNotified) {
            configLoadNotified = true;
            setNotice("error", CONFIG_LOAD_ERROR_TEXT, 0);
          }
          scheduleConfigRetry();
        }
        return false;
      }
      if (disposed || reqSeq !== configLoadSeq) return configLoaded;
      if (configSavedVersion !== startSavedVersion) {
        if (configLoaded) clearConfigLoadFailure();
        return configLoaded;
      }
      committedConfig = normalizeConfig(rawConfig);
      configLoaded = true;
      clearConfigLoadFailure();
      let view = committedConfig;
      for (const pending of pendingConfigChanges) {
        try { view = normalizeConfig(pending(view)); } catch { /* skip preview */ }
      }
      applyVaultSummaries(view);
      state.config = view;
      syncFilterDraftFromConfig(state.config.filters);
      bump("header", "tabs", "channels", "rules", "sounds");
      if (surfaces.size > 0 && state.config.channels.length > 0 && !state.vaultLoaded) {
        void refreshVaultStatus();
      }
      return true;
    })().finally(() => {
      if (configLoadPromise === task) configLoadPromise = null;
    });
    configLoadPromise = task;
    return task;
  }

  // A caller may delete credentials after its own write succeeds. Never
  // let another queued edit consume that write or its rejection.
  async function commitNextConfig() {
    const change = pendingConfigChanges[0];
    try {
      if (!configLoaded && ctx?.storage?.get) {
        const loaded = await loadConfig();
        if (disposed) return;
        if (!loaded || !committedConfig) {
          throw new Error(CONFIG_UNLOADED_WRITE_ERROR);
        }
      }
      const saved = await updateStoredValue(
        ctx.storage,
        STORAGE_CONFIG_KEY,
        current => configSnapshot(normalizeConfig(change(normalizeConfig(current ?? committedConfig)))),
        committedConfig ? { fallback: committedConfig } : undefined,
      );
      committedConfig = normalizeConfig(saved);
      configLoaded = true;
      configSavedVersion += 1;
      clearConfigLoadFailure();
    } finally {
      pendingConfigChanges.shift();
      let view = committedConfig || createDefaultConfig();
      for (const pending of pendingConfigChanges) {
        // A concurrent change can invalidate an optimistic edit (e.g. the
        // channel limit). Its own commit will report that error to its caller.
        try { view = normalizeConfig(pending(view)); } catch { /* skip preview */ }
      }
      applyVaultSummaries(view);
      state.config = view;
    }
  }

  function persistConfig(change = current => current) {
    const optimistic = normalizeConfig(change(state.config));
    configSnapshot(optimistic);
    state.config = optimistic;
    if (disposed || !ctx?.storage?.set) return Promise.resolve(state.config);
    pendingConfigChanges.push(change);
    const write = configWrites.then(commitNextConfig);
    configWrites = write.catch(() => {});
    return write.then(() => state.config);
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
    if (disposed || !file || state.uploadingBlob) return;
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
      audioPlayer.stop();
      await ctx.storage.blobs.delete(blobId);
      if (disposed) return;
      const targetSoundId = `blob:${blobId}`;
      if (EVENT_TYPES.some(ev => state.config.events[ev.id]?.soundId === targetSoundId)) {
        await persistConfig(config => {
          let changed = false;
          const events = { ...config.events };
          for (const ev of EVENT_TYPES) {
            if (events[ev.id]?.soundId === targetSoundId) {
              events[ev.id] = { ...events[ev.id], soundId: ev.defaultSound };
              changed = true;
            }
          }
          return changed ? { ...config, events } : config;
        });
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
      if (res.played) setNotice("ok", `正在试听：${res.label}`);
      else if (res.label !== "播放已停止") setNotice("warn", res.label);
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
    let sending = false;
    try {
      if (!channelCanSend(ch)) {
        throw new Error("渠道尚未保存加密凭据，请先在凭据库解锁状态下保存渠道");
      }
      sending = true;
      state.sending += 1;
      bump("header");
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
    } finally {
      if (sending && !disposed) {
        state.sending -= 1;
        bump("header");
      }
    }
    const { ok, status, summary, attempts, skipped } = result;
    await appendAudit({
      kind: "webhook",
      at: notification.at,
      estimated: notification.estimated,
      event: notification.event,
      target,
      status: skipped ? "skipped" : ok ? "ok" : "failed",
      detail: [status && `HTTP ${status}`, summary, attempts > 0 && `尝试 ${attempts} 次`].filter(Boolean).join(" · "),
    });
    return result;
  }

  async function testSingleChannel(channelId) {
    const ch = state.config.channels.find(item => item.id === channelId);
    if (!ch || disposed || state.testResults.get(channelId)?.testing) return null;
    state.testResults.set(channelId, { testing: true, ok: null, status: 0, summary: "正在发送测试推送…", at: Date.now() });
    bump("channels");
    const result = await sendToChannel(ch, {
      event: "test",
      title: "通知渠道测试",
      summary: "来自 KimiCode+ 消息推送与提示音插件的测试消息。",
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
    if (disposed || state.testingAll) return { total: 0, succeeded: 0, failed: 0, results: [] };
    const enabledChannels = state.config.channels.filter(ch => ch.enabled);
    if (enabledChannels.length === 0) {
      setNotice("warn", "尚无已启用的推送渠道，请先添加并启用至少一个推送渠道。");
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
    if (seenEventKeys.get(key)) return false;
    seenEventKeys.set(key, true);
    return true;
  }

  function dispatchEvent(eventKind, {
    title, summary, sessionId = "", sessionLabel = "", eventKey = "", durationSec = null,
    outboundEvent = eventKind, nowMs = Date.now(), timestamp = 0,
  }) {
    if (disposed) return;
    const at = timestamp || nowMs;
    const estimated = !timestamp;
    const decision = evaluateFilterDecision({ eventKind, sessionId, durationSec, nowMs, config: state.config, cooldownMap });
    if (!decision.allowWebhook && !decision.allowSound) {
      if (decision.reason) void appendAudit({ at, estimated, kind: "filter", event: eventKind, target: "提醒规则", status: "skipped", detail: decision.reason });
      return;
    }
    let dispatched = false;
    if (decision.allowWebhook) {
      const resolvedLabel = sessionLabel || sanitizeSessionLabel(sessionId, sessionTitleCache.get(sessionId));
      for (const channel of state.config.channels) {
        if (!channel.enabled || (channel.events.length && !channel.events.includes(eventKind))) continue;
        dispatched ||= channelCanSend(channel);
        const dedupeKey = webhookDedupeKey(channel.id, eventKey);
        void sendToChannel(channel, {
          event: outboundEvent, title, summary, sessionId, sessionLabel: redact(resolvedLabel),
          timestamp: formatIsoTimestamp(at), at, estimated, dedupeKey,
        });
      }
    }
    if (decision.allowSound && state.config.audio.masterVolume > 0) {
      const playback = audioPlayer.start(decision.soundId, state.config.audio.masterVolume);
      dispatched ||= playback.accepted;
      void auditEventSound(eventKind, decision.soundId, at, estimated, playback.result);
    }
    if (dispatched && eventKind !== "approval_needed") cooldownMap.set(cooldownKey(sessionId, eventKind), nowMs);
  }

  async function auditEventSound(event, soundId, at, estimated, playback) {
    const target = `提示音 · ${resolveSoundLabel(soundId)}`;
    try {
      const result = await playback;
      if (disposed) return;
      await appendAudit({ at, estimated, kind: "sound", event, target, status: result.played ? "ok" : "skipped", detail: result.played ? "已播放" : result.label });
    } catch (err) {
      await appendAudit({ at, estimated, kind: "sound", event, target, status: "failed", detail: errorText(err) });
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

  function notifyApproval(sessionId, interactionId, identity, pendingCount = 1, toolCategory = "", timestamp = 0, nowMs = Date.now()) {
    const eventKey = (interactionId || identity) ? `approval:${sessionId}:${interactionId || identity}` : "";
    if (!rememberEvent(eventKey)) return;
    const { title, summary, sessionLabel } = buildMinimalApprovalNotification({
      sessionId, sessionTitle: sessionTitleCache.get(sessionId), pendingCount, toolCategory,
    });
    dispatchEvent("approval_needed", { title, summary, sessionId, sessionLabel, eventKey, timestamp, nowMs, outboundEvent: "approval_pending" });
  }

  function handleActivityEvent(raw) {
    if (disposed || !raw || typeof raw !== "object") return;
    const type = String(raw.type || "").trim();
    const sessionId = String(raw.session_id || raw.sessionId || "").trim();
    if (!sessionId) return;
    const turnId = String(raw.turn_id || raw.turnId || raw.payload?.turnId || raw.payload?.turn_id || "").trim();
    const payload = raw.payload || {};
    if (raw.origin?.kind === "keepalive_probe" || payload.origin?.kind === "keepalive_probe") return;
    const timestamp = stableEventTimestampMs(raw, payload);
    if (isHistorical(timestamp)) return;
    const nowMs = Date.now();
    const streamIdentity = eventStreamIdentityOf(payload) || eventStreamIdentityOf(raw);

    if (type === "turn.started") {
      turnStartedAt.set(sessionId, { startedAt: timestamp || nowMs, turnId });
      return;
    }
    if (type === "interaction.pending") {
      if (!isEndedInteraction(payload)) {
        const kind = resolveInteractionKind(payload.kind);
        if (kind === "approval" || kind === "") {
          const id = String(payload.interactionId || payload.interaction_id || "").trim();
          notifyApproval(sessionId, id, streamIdentity || timestamp, 1, kind, timestamp, nowMs);
        }
      }
      return;
    }
    if (type !== "turn.ended" && type !== "turns.failed") return;

    const code = payload.errorCode ?? payload.error_code ?? payload.code;
    const status = payload.statusCode ?? payload.status_code;
    const stateName = String(payload.state || payload.status || "").toLowerCase();
    const failed = type === "turns.failed" || ["failed", "error"].includes(stateName) || Boolean(code) || Number(status) >= 400;
    const turnKey = buildTurnEventKey(sessionId, turnId, failed ? "failed" : "completed", timestamp, streamIdentity);
    const eventKey = type === "turns.failed" && !turnId
      ? buildRequestErrorKey(sessionId, payload.requestId ?? payload.request_id, turnId, status, code, timestamp, streamIdentity)
      : turnKey;
    if (!rememberEvent(eventKey)) return;
    if (["canceled", "cancelled", "interrupted", "aborted"].includes(stateName) && !failed) return;

    const start = turnStartedAt.get(sessionId);
    const matchesStart = start && (!turnId || !start.turnId || start.turnId === turnId);
    if (matchesStart) turnStartedAt.delete(sessionId);
    const payloadDurationSec = resolvePayloadDurationSec(payload);
    const durationSec = payloadDurationSec !== null ? payloadDurationSec
      : matchesStart ? Math.max(0, Math.round(((timestamp || nowMs) - start.startedAt) / 1000)) : null;
    if (failed) {
      if (isQuotaErrorCode(status) || isQuotaErrorCode(code)) {
        markQuotaBlocked(sessionId, timestamp || nowMs, turnId ? turnKey : eventKey);
      }
      const detail = code ?? status;
      dispatchEvent("turn_error", {
        eventKey, title: type === "turns.failed" ? "会话回合请求失败" : "会话回合异常中断",
        summary: detail ? `接口返回异常代码 ${errorText(detail)}，回合已中断。` : "回合请求失败中断。",
        sessionId, durationSec, nowMs, timestamp,
      });
      return;
    }
    const blockedAt = quotaBlockedSessions.get(sessionId);
    if (blockedAt !== undefined && (!timestamp || timestamp >= blockedAt)) {
      quotaBlockedSessions.delete(sessionId);
      recentFallbackRecoveries.set(sessionId, nowMs);
      dispatchEvent("quota_recovered", {
        eventKey: turnKey && `${turnKey}:recovery`, title: "429 额度已恢复并继续执行",
        summary: "此前触发 429 限流的会话已成功完成一个回合，额度恢复确认。", sessionId, nowMs, timestamp,
      });
    }
    dispatchEvent("turn_completed", {
      eventKey, title: "长任务回合已完成", sessionId, durationSec, nowMs, timestamp,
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
      eventKey, title: "429 额度恢复并已自动续跑", sessionId, timestamp,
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
      const pendingApprovals = raw.approvals.filter(approval => {
        if (!approval || typeof approval !== "object" || isEndedInteraction(approval)) return false;
        const kind = resolveInteractionKind(approval.kind);
        return Boolean(String(approval.id || "").trim()) && (kind === "approval" || kind === "");
      });
      for (const approval of pendingApprovals) {
        const id = String(approval.id).trim();
        const approvalAt = stableEventTimestampMs(approval);
        if (!isHistorical(approvalAt)) notifyApproval(sessionId, id, "", pendingApprovals.length, "", approvalAt);
      }
    }
    let turn = null;
    if (Array.isArray(raw.turns)) {
      for (let i = raw.turns.length - 1; i >= 0; i -= 1) {
        if (raw.turns[i]?.origin?.kind === "keepalive_probe") continue;
        turn = raw.turns[i];
        break;
      }
    }
    const sessionError = raw.error || session?.error;
    const error = sessionError || turn?.error;
    if (!error || !(isQuotaErrorCode(error.statusCode ?? error.status_code) || isQuotaErrorCode(error.code ?? error))) return;
    const errorTs = stableEventTimestampMs(error, sessionError ? null : turn) || timestamp;
    if (isHistorical(errorTs)) return;
    const key = (!sessionError && buildTurnEventKey(sessionId, turn?.id || turn?.turnId || turn?.turn_id, "failed", errorTs))
      || `session-error:${sessionId}:${eventStreamIdentityOf(raw) || error.message || error.code || 429}`;
    markQuotaBlocked(sessionId, errorTs || Date.now(), key);
  }

  async function loadSessionsMetadata() {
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
  async function updateEventRule(eventId, patch) {
    if (disposed || !state.config.events[eventId]) return;
    try {
      const write = persistConfig(config => {
        const current = config.events[eventId];
        return current ? { ...config, events: { ...config.events, [eventId]: { ...current, ...patch } } } : config;
      });
      bump("rules");
      await write;
    } catch (err) {
      setNotice("error", `保存事件规则失败：${errorText(err)}`);
      bump("rules");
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
    const nextFilters = {
      minTurnDurationSec: Math.round(minDur),
      cooldownSec: Math.round(cd),
      dndEnabled: Boolean(state.filterDraft.dndEnabled),
      dndStart: normalizeHHMM(state.filterDraft.dndStart, "23:00"),
      dndEnd: normalizeHHMM(state.filterDraft.dndEnd, "08:00"),
      dndAllowUrgent: Boolean(state.filterDraft.dndAllowUrgent),
    };
    const hadLoaded = configLoaded;
    const draftPatch = {};
    if (!hadLoaded) {
      for (const key of FILTER_DRAFT_KEYS) {
        if (state.filterDraft[key] !== filterDraftBase[key]) {
          draftPatch[key] = nextFilters[key];
        }
      }
    }
    try {
      const write = persistConfig(config => ({
        ...config,
        filters: hadLoaded ? { ...nextFilters } : { ...config.filters, ...draftPatch },
      }));
      await write;
      if (disposed) return;
      state.filterDraft = { ...state.config.filters };
      filterDraftBase = { ...state.config.filters };
      setNotice("ok", "过滤与静默时段规则已保存并生效。");
    } catch (err) {
      setNotice("error", `保存规则失败：${errorText(err)}`);
    }
    bump("header", "rules");
  }

  async function setMasterVolume(nextVol) {
    if (disposed) return;
    const masterVolume = clampInt(nextVol, 0, 100, 70);
    let write;
    try {
      write = persistConfig(config => ({ ...config, audio: { ...config.audio, masterVolume } }));
    } catch {
      setNotice("error", "音量已在当前窗口生效，写入设置失败，请重试。");
      return;
    }
    bump("sounds");
    try {
      await write;
    } catch {
      setNotice("error", "音量已在当前窗口生效，写入设置失败，请重试。");
    }
  }
  function openPanel(tab = null, reveal = true) {
    if (!disposed && !configLoaded && !configLoadPromise) void loadConfig();
    if (tab && ["channels", "rules", "sounds", "logs"].includes(tab)) {
      state.activeTab = tab;
      bump("tabs");
    }
    if (reveal) {
      activePanelHandle?.open?.();
      if (typeof IntersectionObserver !== "function") void refreshVaultIfNeeded();
    }
  }

  async function init() {
    await Promise.all([loadConfig(), loadAuditLog(), refreshBlobs()]);
    if (disposed) return;

    if (!backgroundMonitoring) return;

    if (ctx?.rightPanel?.mount) {
      activePanelHandle = ctx.rightPanel.mount({
        title: "消息推送",
        render: element => renderSurface(element, { surface: "right-panel" }),
      });
    }

    if (ctx?.entry?.add) {
      entryHandle = ctx.entry.add({
        id: "notifier-panel",
        title: "消息推送",
        icon: BELL_ICON_PATH,
        open: () => openPanel("channels"),
      });
    }

    if (ctx?.commands?.register) {
      try {
        await ctx.commands.register(COMMAND_OPEN, {
          title: "打开消息推送与提示音设置",
          run: () => {
            openPanel("channels");
            return { opened: Boolean(activePanelHandle) };
          },
        });
        if (disposed) {
          await ctx.commands.unregister?.(COMMAND_OPEN);
          return;
        }
        registeredCommands.push(COMMAND_OPEN);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_OPEN} 失败：${errorText(err)}`);
      }

      try {
        await ctx.commands.register(COMMAND_TEST, {
          title: "发送测试推送消息",
          run: () => testAllEnabledChannels(),
        });
        if (disposed) {
          await ctx.commands.unregister?.(COMMAND_TEST);
          return;
        }
        registeredCommands.push(COMMAND_TEST);
      } catch (err) {
        ctx.log?.("warn", `注册命令 ${COMMAND_TEST} 失败：${errorText(err)}`);
      }
    }

    if (disposed) return;
    syncActiveSessionSubscription(getActiveSessionId(ctx));
    globalThis.addEventListener?.("ekd:active-session", onActiveSessionWindowEvent);

    subscriptions.push(safeSubscribe(ctx, "activity", handleActivityEvent));
    subscriptions.push(safeSubscribe(ctx, "recovery", handleRecoveryEvent));
    void loadSessionsMetadata();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    onDispose?.(controller);
    clearTimeout(noticeTimer);
    clearConfigRetry();
    vaultChannelSummaries = null;
    wipeChannelDraft(state.channelDraft);
    state.channelDraft = null;
    state.filterDraft = null;
    state.testResults.clear();
    state.blobs.items = [];
    for (const cache of [cooldownMap, turnStartedAt, seenEventKeys, sessionTitleCache, quotaBlockedSessions, recentFallbackRecoveries]) cache.clear();
    audioPlayer.dispose();
    globalThis.removeEventListener?.("ekd:active-session", onActiveSessionWindowEvent);
    for (const handle of [...subscriptions, activeSessionSub, entryHandle, activePanelHandle]) {
      try { handle?.dispose?.(); } catch {}
    }
    for (const surface of [...surfaces]) {
      try { surface.cleanup(); } catch {}
    }
    surfaces.clear();
    subscriptions.length = 0;
    activeSessionSub = null;
    activePanelHandle = null;
    entryHandle = null;
    activeSessionId = "";
    for (const cmd of registeredCommands.splice(0, registeredCommands.length)) {
      try {
        void ctx?.commands?.unregister?.(cmd)?.catch?.(() => {});
      } catch {}
    }
  }

  const isDisposed = () => disposed;
  const { loadAuditLog, appendAudit, clearAuditLog } = createAuditStore({ ctx, state, isDisposed, bump, errorText, setNotice });
  const channelActions = createChannelActions({ state, isDisposed, bump, refreshVaultStatus, coreRequest, persistConfig, setNotice, errorText });
  const mountSurface = createPanel(ctx, {
    state, bump, surfaces, channelActions, testSingleChannel, testAllEnabledChannels, clearAuditLog,
    refreshVaultStatus: refreshVaultIfNeeded, setNotice, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio, stopSound: audioPlayer.stop,
    updateEventRule, saveFilterDraft, openPanel,
  });
  function renderSurface(container, options) {
    if (!disposed && !configLoaded && !configLoadPromise) void loadConfig();
    return mountSurface(container, options);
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

export { createNotifierController };
