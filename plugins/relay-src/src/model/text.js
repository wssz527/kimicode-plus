const encoder = new TextEncoder();

export function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function uid(prefix = "id") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function errorText(error) {
  return String(error?.message || error || "未知错误");
}

export function truncateText(text, maxChars) {
  const raw = String(text ?? "");
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, Math.max(0, maxChars - 1)).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

export function utf8Length(text) {
  return encoder.encode(text).length;
}

export function truncateUtf8Bytes(text, maxBytes, marker = "…") {
  const raw = String(text ?? "");
  if (utf8Length(raw) <= maxBytes) return raw;
  if (utf8Length(marker) > maxBytes) return "";
  let lo = 0;
  let hi = raw.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (utf8Length(raw.slice(0, mid)) + utf8Length(marker) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  return raw.slice(0, lo).replace(/[\uD800-\uDBFF]$/, "") + marker;
}

export function formatDuration(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  if (value < 60000) return `${(value / 1000).toFixed(1)} 秒`;
  const min = Math.floor(value / 60000);
  if (min < 60) return `${min} 分 ${Math.floor(value / 1000) % 60} 秒`;
  return `${Math.floor(min / 60)} 小时 ${min % 60} 分`;
}
