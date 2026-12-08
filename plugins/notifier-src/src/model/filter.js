import { EVENT_TYPE_MAP } from "./events.js";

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
  const cdKey = cooldownKey(sessionId, eventKind);
  if (eventKind !== "approval_needed" && cooldownMs > 0 && cooldownMap instanceof Map) {
    const lastAt = cooldownMap.get(cdKey);
    if (typeof lastAt === "number" && nowMs - lastAt < cooldownMs) {
      return {
        allowWebhook: false,
        allowSound: false,
        reason: `冷却防抖中（${filters.cooldownSec}s 内已触发）`,
      };
    }
  }

  return {
    allowWebhook: Boolean(evRule.webhook),
    allowSound: Boolean(evRule.sound && evRule.soundId !== "none"),
    soundId: evRule.soundId,
    reason: "",
  };
}

export function cooldownKey(sessionId, eventKind) {
  return `${sessionId || "global"}::${eventKind}`;
}

export function nextDndBoundary(now, startHHMM, endHHMM) {
  const start = parseMinutesOfDay(startHHMM);
  const end = parseMinutesOfDay(endHHMM);
  if (start === null || end === null || start === end) return 0;
  return Math.min(...[start, end].map(minutes => {
    const boundary = new Date(now);
    boundary.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
    if (+boundary <= now) boundary.setDate(boundary.getDate() + 1);
    return +boundary;
  }));
}
