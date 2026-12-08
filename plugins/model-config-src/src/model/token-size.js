export const MAX_SAFE_TOKENS = 1_000_000_000;

export const CONTEXT_PRESETS = [
  { label: "128K", value: 131072 },
  { label: "256K", value: 262144 },
  { label: "512K", value: 524288 },
  { label: "1M", value: 1048576 },
];

export const OUTPUT_PRESETS = [
  { label: "8K", value: 8192 },
  { label: "16K", value: 16384 },
  { label: "32K", value: 32768 },
  { label: "64K", value: 65536 },
];

export function formatTokenSize(size) {
  if (!Number.isSafeInteger(size) || size < 1) return "";
  if (size % 1000 !== 0) {
    if (size % 1048576 === 0) return `${size / 1048576}M`;
    if (size % 1024 === 0) return `${size / 1024}K`;
  }
  return String(size);
}

const rangeError = "请输入 1 到 1,000,000,000 之间的 Token 数。";

export function parseTokenSize(raw) {
  const text = String(raw ?? "").trim().replace(/[,\s_]/g, "");
  if (!text) return { value: null, error: "" };
  const match = /^(\d+)(?:\.(\d+))?([KM]B?)?$/i.exec(text);
  if (!match || (match[2] && !match[3])) {
    return { value: null, error: "请输入整数或带 K / M 的数值，例如 128.5K、1.5M。" };
  }
  const [, whole, decimals = "", suffix] = match;
  const integer = whole.replace(/^0+(?=\d)/, "");
  if (integer.length > 10) return { value: null, error: rangeError };
  const fraction = decimals.replace(/0+$/, "");
  const unit = suffix?.[0].toUpperCase();
  const multiplier = unit === "M" ? 1_048_576n : unit === "K" ? 1_024n : 1n;
  const fractionError = "换算后必须是整数。1 K = 1,024，1 M = 1,048,576。";
  if (fraction.length > 20) return { value: null, error: fractionError };
  const scale = 10n ** BigInt(fraction.length);
  const numerator = BigInt(integer + fraction) * multiplier;
  if (numerator < scale || numerator > BigInt(MAX_SAFE_TOKENS) * scale) {
    return { value: null, error: rangeError };
  }
  if (numerator % scale !== 0n) return { value: null, error: fractionError };
  return { value: Number(numerator / scale), error: "" };
}

export function exactTokenCount(count) {
  return count.toLocaleString("zh-CN");
}

export function tokenHint(value, max, emptyText) {
  const amount = value ? `${exactTokenCount(value)} Token` : emptyText;
  return `${amount} · 可填 1–${exactTokenCount(max)} Token`;
}
