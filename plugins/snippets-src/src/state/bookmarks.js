import { cleanString, generateId, normalizeTags } from "../model/excerpt.js";
import { redactContent } from "../model/redact-rules.js";

export const MAX_BOOKMARKS = 200;
const MAX_EXCERPT = 1600;
const REDACTION_VERSION = 1;

function redactFields(item, redactor, redactPaths) {
  const redact = value => redactContent(redactor, value, redactPaths).text;
  const tags = Array.isArray(item.tags) ? item.tags.map(redact) : redact(item.tags);
  return {
    sessionTitle: cleanString(redact(item.sessionTitle), 100) || "未命名会话",
    note: cleanString(redact(item.note), 240),
    tags: normalizeTags(tags),
  };
}

export function normalizeBookmarks(raw, redactor) {
  const source = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
  const seen = new Set();
  const items = [];
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const id = cleanString(item.id, 80);
    const excerpt = String(item.excerpt ?? item.redactedExcerpt ?? "").trim();
    if (!id || !excerpt || seen.has(id)) continue;
    seen.add(id);
    const redactPaths = item.redactionVersion !== REDACTION_VERSION || item.pathsRedacted !== false;
    items.push({
      id,
      sessionId: cleanString(item.sessionId, 128),
      messageId: cleanString(item.messageId, 128),
      role: item.role === "user" ? "user" : "assistant",
      excerpt: redactContent(redactor, excerpt, redactPaths).text.slice(0, MAX_EXCERPT),
      ...redactFields(item, redactor, redactPaths),
      createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : Date.now(),
      redactionVersion: REDACTION_VERSION,
      pathsRedacted: redactPaths,
    });
    if (items.length >= MAX_BOOKMARKS) break;
  }
  return items;
}

export function createBookmark({ message, sessionId, sessionTitle, note, tags, redactPaths = true }, redactor) {
  const result = redactContent(redactor, message.text, redactPaths);
  return {
    result,
    item: {
      id: generateId("bm"),
      sessionId,
      messageId: message.id,
      role: message.role,
      excerpt: result.text.slice(0, MAX_EXCERPT),
      ...redactFields({ sessionTitle, note, tags }, redactor, redactPaths),
      createdAt: Date.now(),
      redactionVersion: REDACTION_VERSION,
      pathsRedacted: redactPaths,
    },
  };
}
