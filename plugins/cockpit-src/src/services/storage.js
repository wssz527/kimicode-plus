import { DEFAULT_SHELL_STALL_MINUTES, DEFAULT_SUBAGENT_STALL_MINUTES } from "../model/stall-policy.js";

export const STORAGE_FLOATING_OPEN = "cockpit.floatingHudOpen";
export const STORAGE_FLOATING_COLLAPSED = "cockpit.floatingHudCollapsed";
export const STORAGE_HUD_GUARD_ALERTS = "cockpit.hudGuardAlerts";
export const STORAGE_HUD_RELAY_SNAPSHOT = "cockpit.hudRelaySnapshot";
export const STORAGE_HUD_COLLAPSED = "cockpit:hudCollapsed:v1";
export const STORAGE_IGNORED_ISSUES = "cockpit:ignoredIssues:v1";
export const DEFAULT_SETTINGS = Object.freeze({
  stallMinutes: DEFAULT_SHELL_STALL_MINUTES,
  subagentStallMinutes: DEFAULT_SUBAGENT_STALL_MINUTES,
  pollSeconds: 6,
  hudAutoShow: false,
});
export function clampNumber(value, min, max, fallback) {
  const n = value === null || value === "" ? NaN : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeSettings(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  return {
    stallMinutes: clampNumber(input.stallMinutes, 2, 120, DEFAULT_SETTINGS.stallMinutes),
    subagentStallMinutes: clampNumber(input.subagentStallMinutes ?? DEFAULT_SUBAGENT_STALL_MINUTES, 5, 240, DEFAULT_SUBAGENT_STALL_MINUTES),
    pollSeconds: clampNumber(input.pollSeconds, 3, 60, DEFAULT_SETTINGS.pollSeconds),
    hudAutoShow: Boolean(input.hudAutoShow),
  };
}
