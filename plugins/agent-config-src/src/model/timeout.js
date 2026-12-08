export const MIN_TIMEOUT_MS = 1000;
export const MAX_TIMEOUT_MS = 7_200_000;
export const timeoutRange = "1–7200 秒（1000–7200000 毫秒，精确到 1 毫秒）";

export function parseTimeout(raw, defaultUnit = "s") {
  const text = String(raw ?? "").trim();
  if (!text) return { value: null, error: null };
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|min)?$/i.exec(text);
  const unit = match?.[2]?.toLowerCase() ?? defaultUnit;
  const digits = unit === "ms" ? 0 : 3;
  const [whole = "", fraction = ""] = (match?.[1] ?? "").split(".");
  const precision = fraction.replace(/0+$/, "").length;
  const factor = { ms: 1, s: 1000, min: 60000 }[unit];
  const value = Math.round(Number(match?.[1]) * factor);
  if (!match || !whole || precision > digits || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    return { value: null, error: `请输入 ${timeoutRange}，例如 1.5s 或 1501ms。` };
  }
  return { value, error: null };
}

export function readTimeoutMs(pool) {
  if (!pool || pool.clearTimeout === true) return 0;
  const direct = pool.timeoutMs ?? pool.timeout_ms;
  if (direct != null && direct !== "") {
    const value = Number(direct);
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  }
  const legacy = pool.timeoutSeconds == null ? Number(pool.timeoutMinutes) * 60 : Number(pool.timeoutSeconds);
  const value = Math.round(legacy * 1000);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function timeoutSecondsText(ms) {
  return ms > 0 ? String(ms / 1000) : "";
}

export function formatTimeout(ms, empty = "未设置") {
  return ms > 0 ? `${timeoutSecondsText(ms)} 秒` : empty;
}
