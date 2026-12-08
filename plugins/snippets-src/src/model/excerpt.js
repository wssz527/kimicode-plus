function extractMessageText(msg) {
  if (!msg || typeof msg !== "object") return "";
  if (typeof msg.text === "string" && msg.text.trim()) return msg.text.trim();
  if (typeof msg.content === "string" && msg.content.trim()) return msg.content.trim();
  if (Array.isArray(msg.content)) {
    const parts = [];
    for (const block of msg.content) {
      if (typeof block === "string" && block.trim()) {
        parts.push(block.trim());
      } else if (block && typeof block === "object") {
        const t = String(block.type || "").toLowerCase();
        if ((t === "" || t === "text" || t === "output_text" || t === "input_text") && typeof block.text === "string" && block.text.trim()) {
          parts.push(block.text.trim());
        }
      }
    }
    return parts.join("\n\n").trim();
  }
  return "";
}

export function extractSessionMessages(view, historyPage) {
  const rawList = [];
  if (Array.isArray(historyPage?.messages) && historyPage.messages.length > 0) {
    rawList.push(...historyPage.messages);
  }
  if (Array.isArray(view?.messages) && view.messages.length > 0) {
    rawList.push(...view.messages);
  } else if (Array.isArray(view?.turns)) {
    for (const turn of view.turns) {
      if (Array.isArray(turn?.messages)) {
        rawList.push(...turn.messages);
      } else {
        if (turn?.userMessage || turn?.prompt) {
          rawList.push({
            id: `${turn.turnId || turn.turn_id || "t"}-u`,
            role: "user",
            text: typeof turn.userMessage === "string" ? turn.userMessage : (turn.prompt || ""),
            createdAt: turn.startedAt || turn.started_at,
          });
        }
        if (turn?.assistantMessage || turn?.response || turn?.text) {
          rawList.push({
            id: `${turn.turnId || turn.turn_id || "t"}-a`,
            role: "assistant",
            text: typeof turn.assistantMessage === "string" ? turn.assistantMessage : (turn.response || turn.text || ""),
            createdAt: turn.endedAt || turn.ended_at || turn.startedAt || turn.started_at,
          });
        }
      }
    }
  }

  const out = [];
  const seen = new Set();
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;
    const roleRaw = String(item.role || item.type || "").toLowerCase();
    if (roleRaw !== "user" && roleRaw !== "user_message" && roleRaw !== "assistant" && roleRaw !== "assistant_message") {
      continue;
    }
    const role = roleRaw.startsWith("user") ? "user" : "assistant";
    const text = extractMessageText(item);
    if (!text) continue;
    const id = String(item.id || item.messageId || item.message_id || `${role}-${i}`);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      role,
      text,
      at: item.at || item.createdAt || item.created_at || "",
    });
  }
  return out;
}

export function cleanString(value, maxLen = 200) {
  return String(value ?? "").trim().slice(0, maxLen);
}

export function normalizeTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw ?? "").split(/[,，\s]+/);
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const tag = String(item ?? "").trim().replace(/^#+/, "").slice(0, 24);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}

export function generateId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function formatShortTime(ts) {
  const ms = typeof ts === "number" ? ts : Date.parse(String(ts || ""));
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
