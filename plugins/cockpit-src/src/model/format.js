export function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

export function isCoreDisconnectedError(cause) {
  const code = typeof cause?.code === "string" ? cause.code.toUpperCase() : "";
  const status = typeof cause?.status === "number" ? cause.status : 0;
  const msg = errorText(cause).toLowerCase();
  if (
    code === "PLUGIN_CORE_UNAVAILABLE"
    || code === "CORE_UNAVAILABLE"
    || code === "ECONNREFUSED"
    || code === "NETWORK_ERROR"
    || status === 503
    || status === 502
  ) {
    return true;
  }
  return (
    msg.includes("尚未就绪")
    || msg.includes("未连接")
    || msg.includes("failed to fetch")
    || msg.includes("networkerror")
    || msg.includes("econnrefused")
    || msg.includes("connection refused")
    || msg.includes("socket")
  );
}

export function parseTimestampMs(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return numeric < 1e12 ? numeric * 1000 : numeric;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export function shortWorkdir(cwd) {
  const raw = typeof cwd === "string" ? cwd.trim() : "";
  if (!raw) return "";
  const normalized = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return raw;
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length <= 2) return normalized;
  return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
}

export function formatDuration(ms) {
  const safe = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0;
  if (safe < 60) return `${safe}s`;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

export function formatTokens(count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

export function formatClock(ms) {
  if (!ms) return "--:--:--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function truncateText(text, maxLen = 280) {
  const raw = typeof text === "string" ? text.trim() : "";
  if (!raw) return "";
  if (raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen - 1)}…`;
}

export function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}
