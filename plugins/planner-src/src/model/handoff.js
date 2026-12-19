import { roleLabel } from '../services/site-adapters.js';
import { planHandoffSummary } from './markdown.js';

/** Returns the final directory component for POSIX and Windows session cwds. */
export function sessionDirectoryLabel(cwd) {
  const raw = String(cwd ?? "");
  if (!raw) return "";
  const trimmed = raw.replace(/[\\/]+$/, "");
  if (!trimmed) return raw.includes("\\") && !raw.includes("/") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]+/);
  return parts[parts.length - 1] || "";
}

export function buildHandoffText(messages, selectedIds, meta = {}) {
  const wanted = selectedIds instanceof Set ? selectedIds : new Set(Array.isArray(selectedIds) ? selectedIds : []);
  const chosen = (Array.isArray(messages) ? messages : []).filter(message => wanted.has(message.id));
  if (!chosen.length) return "";
  const source = meta.site ? `来自 ${meta.site} 的网页对话` : meta.sessionTitle ? `来自 Code 会话《${meta.sessionTitle}》` : "规划交接";
  const lines = [`${source}（${chosen.length} 条消息，原文摘录）`, ""];
  for (const message of chosen) {
    lines.push(`【${message.label || roleLabel(message.role)}】`);
    lines.push(message.text);
    lines.push("");
  }
  const summary = meta.sessionTitle ? planHandoffSummary(chosen.filter(message => message.role === "assistant").map(message => message.text).join("\n\n")) : "";
  if (summary) lines.splice(2, 0, "## 决策与验证摘要", "", summary, "", "## 所选规划原文", "");
  return lines.join("\n").trim();
}

function defaultHandoffMode(targetId) {
  return targetId ? "inherit" : "plan";
}

/**
 * Builds the handoff payload. `cwd`, `model` and `title` belong to a new session
 * only; an existing target must never carry them, because the core would ignore
 * them but the UI would still imply the existing session was reconfigured.
 */
export function handoffInput({ text = "", targetId = "", target = "", mode = "", cwd = "", model = "", title = "" } = {}) {
  const lines = String(text || "").trim();
  const resolvedTarget = String(targetId || target || "").trim();
  const allowed = ["normal", "plan", "tower", ...(resolvedTarget ? ["inherit"] : [])];
  const payload = { text: lines, mode: allowed.includes(mode) ? mode : defaultHandoffMode(resolvedTarget) };
  if (resolvedTarget) {
    payload.targetId = resolvedTarget;
    return payload;
  }
  for (const key of ["cwd", "model", "title"]) {
    const value = ({ cwd, model, title })[key];
    if (typeof value === "string" && value.trim()) payload[key] = value.trim();
  }
  return payload;
}

export function sameHandoffPayload(a, b) {
  if (!a || !b) return false;
  return a.text === b.text
    && (a.targetId || "") === (b.targetId || "")
    && (a.mode || defaultHandoffMode(a.targetId)) === (b.mode || defaultHandoffMode(b.targetId))
    && (a.cwd || "") === (b.cwd || "")
    && (a.model || "") === (b.model || "")
    && (a.title || "") === (b.title || "");
}

/** Decides what a fill should do before touching the page input. A non-empty
 * draft is never overwritten without an explicit append/replace choice. */
export function fillPlan({ before = "", text = "", choice = "" } = {}) {
  const existing = String(before || "");
  const incoming = String(text || "");
  if (!incoming.trim()) return { ok: false, error: "没有可填入的内容" };
  if (!existing.trim()) return { ok: true, text: incoming, append: false, mode: "write" };
  if (choice === "append") {
    const separator = existing.endsWith("\n") ? "\n" : "\n\n";
    return { ok: true, text: existing.replace(/[ \t]+$/g, "") + separator + incoming, append: true, mode: "append" };
  }
  // `append: false` is what the host uses to clear the composer first. Marking a
  // replace as append would leave the old draft in front of the new text.
  if (choice === "replace") return { ok: true, text: incoming, append: false, mode: "replace" };
  return { ok: false, needsChoice: true, error: "网页输入框已有内容，请选择追加或覆盖" };
}

export function verifyDraftFill(expected, readBack) {
  const normalize = value => String(value ?? "").replace(/\r\n/g, "\n").trim();
  const wanted = normalize(expected);
  const got = normalize(readBack);
  return { ok: Boolean(wanted) && wanted === got, wanted, got };
}

/** Builds a text summary from a real `sessions.view` answer. Only text the core
 * returned is used; tool names are kept, tool output is not invented. */
export function sessionSummary(view, options = {}) {
  const maxMessages = Math.min(40, Math.max(1, Number(options.maxMessages) || 16));
  const maxChars = Math.min(12000, Math.max(500, Number(options.maxChars) || 4000));
  const session = view?.session || {};
  const title = String(session.title || "未命名会话");
  const raw = (Array.isArray(view?.messages) ? view.messages : []).filter(m => m?.origin?.kind !== "keepalive_probe");
  const lines = [`Code 会话《${title}》摘要（最近 ${Math.min(raw.length, maxMessages)} 条消息，原文摘录）`, ""];
  const chosen = raw.slice(-maxMessages);
  let total = lines.join("\n").length;
  let truncated = raw.length > chosen.length;
  for (const message of chosen) {
    const text = String(message?.text || "").trim();
    if (!text) continue;
    const role = roleLabel(message?.role || "unknown");
    const head = message?.tool ? `【工具 · ${String(message.tool).slice(0, 60)}】` : `【${role}】`;
    let body = text;
    if (total + body.length > maxChars) {
      body = body.slice(0, Math.max(0, maxChars - total)) + "…";
      truncated = true;
    }
    lines.push(head, body, "");
    total += head.length + body.length;
    if (total >= maxChars) { truncated = true; break; }
  }
  return { title, text: lines.join("\n").trim(), truncated };
}

/**
 * Extracts explicit diff blocks from a session's messages when the host does
 * not expose a git working-tree diff or the working tree is clean. Never
 * fabricates changes that were not present in the session record.
 */
export function extractMessageDiffs(view, maxChars = 8000) {
  const raw = (Array.isArray(view?.messages) ? view.messages : []).filter(m => m?.origin?.kind !== "keepalive_probe");
  const blocks = [];
  const fencePattern = /```diff\r?\n([\s\S]*?)```/g;
  for (const message of raw) {
    const text = String(message?.text || "");
    if (!text.trim()) continue;
    let foundFence = false;
    fencePattern.lastIndex = 0;
    let match;
    while ((match = fencePattern.exec(text))) {
      const body = String(match[1] || "").trim();
      if (body) {
        blocks.push(body);
        foundFence = true;
      }
    }
    if (!foundFence && /(?:^|\n)diff --git /.test(text)) {
      const start = text.indexOf("diff --git ");
      const snippet = text.slice(start).trim();
      if (snippet) blocks.push(snippet);
    }
  }
  if (!blocks.length) return { text: "", truncated: false };
  const combined = blocks.join("\n\n");
  if (combined.length <= maxChars) return { text: combined, truncated: false };
  return { text: combined.slice(0, maxChars) + "\n…（Diff 已按长度上限截断）", truncated: true };
}

/**
 * Shapes a session's workspace git diff (from `sessions.diff`) or message diff
 * snippets into text safe for filling into a web composer without auto-sending.
 */
export function sessionDiff(diffAnswer, view, options = {}) {
  const maxChars = Math.min(16000, Math.max(500, Number(options.maxChars) || 8000));
  const title = String(diffAnswer?.title || view?.session?.title || "未命名会话");
  const status = String(diffAnswer?.status || "").trim();
  const diff = String(diffAnswer?.diff || "").trim();
  if (diffAnswer?.available && !diffAnswer?.clean && (diff || status)) {
    const location = String(diffAnswer.cwd || "").trim() || "工作区";
    const lines = [`Code 会话《${title}》工作区 Diff（${location}）`, ""];
    if (status) {
      lines.push("变更文件：", status, "");
    }
    let truncated = Boolean(diffAnswer.truncated);
    if (diff) {
      const used = lines.join("\n").length + 16;
      const room = Math.max(200, maxChars - used);
      let body = diff;
      if (body.length > room) {
        body = body.slice(0, room) + "\n…（Diff 已按长度上限截断）";
        truncated = true;
      }
      lines.push("```diff", body, "```");
    }
    return { ok: true, title, text: lines.join("\n").trim(), source: "git", truncated };
  }
  const fromMessages = extractMessageDiffs(view, maxChars - 120);
  if (fromMessages.text) {
    return {
      ok: true,
      title,
      text: `Code 会话《${title}》消息中的 Diff 片段\n\n\`\`\`diff\n${fromMessages.text}\n\`\`\``,
      source: "messages",
      truncated: fromMessages.truncated,
    };
  }
  return {
    ok: false,
    title,
    text: "",
    truncated: false,
    error: String(diffAnswer?.reason || "").trim() || "该会话工作区没有未提交的 Git 变更，也没有可提取的 Diff 片段，请改选“会话摘要”。",
  };
}

export { defaultHandoffMode };
