import { getLocale, statusText } from "../../vendor/i18n.js";
import { statusAppearance } from "../../vendor/metrics.js";

export function displayStatus(activity, quota = "unknown") {
  return quota === "exhausted" || (quota === "unknown" && activity === "idle") ? quota : activity;
}

export function monitorStatusAppearance(status) {
  if (status === "exhausted") return "off";
  if (status === "unknown") return "warn";
  return statusAppearance(status);
}

export function monitorStatusText(status) {
  if (status === "exhausted") return localized("额度耗尽", "Quota exhausted");
  if (status === "unknown") return localized("额度未知", "Quota unknown");
  return statusText(status);
}

export function localized(chinese, english) {
  return getLocale() === "zh" ? chinese : english;
}
