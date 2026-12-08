import { createNotifierController } from "../state/controller.js";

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
export async function activate(ctx) {
  const existing = getLiveController();
  if (existing) {
    try { existing.dispose(); } catch {}
    setLiveController(null);
  }
  const controller = createNotifierController(ctx, { backgroundMonitoring: true, onDispose: value => {
    if (getLiveController() === value) setLiveController(null);
  } });
  setLiveController(controller);
  ctx?.onDispose?.(() => controller.dispose());
  await controller.init();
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
  let disposed = false;
  ctx?.onDispose?.(() => { disposed = true; standalone.dispose(); });
  await standalone.init();
  if (disposed) return () => {};
  const unmount = standalone.renderSurface(element, { surface: "settings" });
  return () => {
    try { unmount(); } catch {}
    standalone.dispose();
  };
}

export { PLUGIN_ID, COMMAND_OPEN, COMMAND_TEST } from "../state/commands.js";
export { BELL_ICON_PATH, formatBytes, formatDateTime } from "../ui/dom.js";
export { AUDIT_LIMIT } from "../state/audit.js";
export { CHANNEL_TYPES, BARK_LEVELS, createDefaultConfig, normalizeChannel, stripChannelSecrets, normalizeConfig, validateHttpsUrl, validateTelegramToken, validateChannelDraft } from "../model/config.js";
export { EVENT_TYPES, formatDurationSec, sanitizeSessionLabel, buildMinimalApprovalNotification, stableEventTimestampMs, buildTurnEventKey, buildRequestErrorKey, buildRecoveryEventKey, eventStreamIdentityOf } from "../model/events.js";
export { isWithinDndWindow, evaluateFilterDecision } from "../model/filter.js";
export { BUILTIN_SOUNDS, MAX_BLOB_FILE_BYTES, DEFAULT_BLOB_QUOTA_BYTES, bytesToBase64, base64ToBytes, resolveAudioMime, sanitizeBlobFileName, displayBlobName } from "../services/audio.js";
export { describeChannelTarget } from "../services/vault.js";
export { sanitizeErrorText } from "../services/delivery.js";
