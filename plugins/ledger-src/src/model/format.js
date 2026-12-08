export function normalizedStatus(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function finiteInt(...candidates) {
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw) && Math.trunc(raw) === raw) {
      return raw;
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (/^-?\d+$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return null;
}

export function finiteNumber(...candidates) {
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function parseTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  return 0;
}

export function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatFullDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDuration(durationMs) {
  const n = finiteNumber(durationMs);
  if (n === null || n < 0) return "";
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} s`;
  const minutes = Math.floor(n / 60_000);
  const seconds = Math.round((n % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function truncateLine(text, maxLen = 140) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxLen) return clean;
  const characters = Array.from(clean);
  return characters.length > maxLen ? `${characters.slice(0, maxLen - 1).join("")}…` : clean;
}

export function truncateOutput(text, limit = 4000) {
  const raw = String(text ?? "");
  if (raw.length <= limit) return { text: raw, truncated: false, totalChars: raw.length };
  const headSize = Math.floor(limit * 0.45);
  const tailSize = limit - headSize;
  const omitted = raw.length - headSize - tailSize;
  return {
    text: `${raw.slice(0, headSize)}\n\n…（中间省略 ${omitted} 字符）…\n\n${raw.slice(raw.length - tailSize)}`,
    truncated: true,
    totalChars: raw.length,
  };
}

export function errorText(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err;
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

export function utf8ByteLength(str) {
  if (typeof TextEncoder === "function") {
    return new TextEncoder().encode(str).length;
  }
  return new Blob([str]).size;
}

export function parseJsonObjectSafe(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}
