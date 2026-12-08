import { DEFAULT_SHELL_STALL_MINUTES, DEFAULT_SUBAGENT_STALL_MINUTES } from "../model/stall-policy.js";

export const SETTING_BOUNDS = Object.freeze({
  toolFailThreshold: { min: 2, max: 20, fallback: 3 },
  taskStallMinutes: { min: 1, max: 180, fallback: DEFAULT_SHELL_STALL_MINUTES },
  subagentStallMinutes: { min: 5, max: 240, fallback: DEFAULT_SUBAGENT_STALL_MINUTES },
  cacheMissThresholdPct: { min: 20, max: 95, fallback: 60 },
  cacheMinInputTokens: { min: 1000, max: 200000, fallback: 8000 },
  scanIntervalSeconds: { min: 5, max: 120, fallback: 12 },
});

export const DEFAULT_SETTINGS = Object.freeze({
  toolFailThreshold: 3,
  taskStallMinutes: DEFAULT_SHELL_STALL_MINUTES,
  subagentStallMinutes: DEFAULT_SUBAGENT_STALL_MINUTES,
  cacheMissThresholdPct: 60,
  cacheMinInputTokens: 8000,
  scanIntervalSeconds: 12,
  showFloatingBanner: true,
  linkCockpit: true,
});

export const SETTING_KEYS = Object.freeze([
  "toolFailThreshold",
  "taskStallMinutes",
  "subagentStallMinutes",
  "cacheMissThresholdPct",
  "cacheMinInputTokens",
  "scanIntervalSeconds",
  "showFloatingBanner",
  "linkCockpit",
]);

function clampInt(raw, min, max, fallback) {
  const num = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? "").trim());
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    toolFailThreshold: clampInt(
      src.toolFailThreshold,
      SETTING_BOUNDS.toolFailThreshold.min,
      SETTING_BOUNDS.toolFailThreshold.max,
      SETTING_BOUNDS.toolFailThreshold.fallback,
    ),
    taskStallMinutes: clampInt(
      src.taskStallMinutes,
      SETTING_BOUNDS.taskStallMinutes.min,
      SETTING_BOUNDS.taskStallMinutes.max,
      SETTING_BOUNDS.taskStallMinutes.fallback,
    ),
    subagentStallMinutes: clampInt(src.subagentStallMinutes, 5, 240, DEFAULT_SUBAGENT_STALL_MINUTES),
    cacheMissThresholdPct: clampInt(
      src.cacheMissThresholdPct,
      SETTING_BOUNDS.cacheMissThresholdPct.min,
      SETTING_BOUNDS.cacheMissThresholdPct.max,
      SETTING_BOUNDS.cacheMissThresholdPct.fallback,
    ),
    cacheMinInputTokens: clampInt(
      src.cacheMinInputTokens,
      SETTING_BOUNDS.cacheMinInputTokens.min,
      SETTING_BOUNDS.cacheMinInputTokens.max,
      SETTING_BOUNDS.cacheMinInputTokens.fallback,
    ),
    scanIntervalSeconds: clampInt(
      src.scanIntervalSeconds,
      SETTING_BOUNDS.scanIntervalSeconds.min,
      SETTING_BOUNDS.scanIntervalSeconds.max,
      SETTING_BOUNDS.scanIntervalSeconds.fallback,
    ),
    showFloatingBanner: typeof src.showFloatingBanner === "boolean"
      ? src.showFloatingBanner
      : DEFAULT_SETTINGS.showFloatingBanner,
    linkCockpit: typeof src.linkCockpit === "boolean" ? src.linkCockpit : DEFAULT_SETTINGS.linkCockpit,
  };
}
