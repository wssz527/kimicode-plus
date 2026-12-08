import { truncateText, stripHtmlTags } from "../model/events.js";

export function sanitizeErrorText(err, redactFn) {
  const text = stripHtmlTags(err?.message ?? err ?? "未知错误");
  const redacted = (redactFn ? redactFn(text) : text)
    .replace(/https?:\/\/[^\s<>"']+/gi, "[REDACTED]")
    .replace(/\b\d{5,}:[a-z0-9_-]{10,}\b/gi, "[REDACTED]");
  return truncateText(redacted, 180);
}
function webhookDedupeKey(channelId, eventKey) {
  if (!eventKey) return "";
  const key = `${channelId}:${eventKey}`;
  const bytes = new TextEncoder().encode(key);
  if (bytes.length <= 256) return key;
  let hash = 14695981039346656037n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return `${channelId}:event:${hash.toString(16)}`;
}

export { webhookDedupeKey };
