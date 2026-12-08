import { truncateText } from "./text.js";

export function promptSignatureOf(promptText) {
  const raw = String(promptText || "");
  let hash = 5381;
  for (let i = 0; i < raw.length; i += 1) {
    hash = ((hash << 5) + hash + raw.charCodeAt(i)) | 0;
  }
  return `${raw.length}:${(hash >>> 0).toString(36)}`;
}

// Truncation-safe companion of promptSignatureOf: hosts may store user messages
// truncated to ~20 KB, so a full-prompt signature would never match. The prefix
// signature only covers the first PROMPT_PREFIX_SIGNATURE_CHARS characters and
// is also computed over the bounded prompt the host actually received.
const PROMPT_PREFIX_SIGNATURE_CHARS = 4000;
const HOST_TRUNCATION_SUFFIXES = [
  "\n…（内容已截断）",
  "…（内容已截断）",
  "（内容已截断）",
  "[...内容已截断，完整记录请打开对应会话查看]",
  "[...内容已截断]",
  "...[truncated]",
  "[truncated]",
];

export function promptPrefixSignatureOf(promptText) {
  const raw = String(promptText || "");
  // Always hash the truncated head: a host-truncated copy of the message and
  // the full prompt then share one signature (same length key, same digest).
  const head = raw.length > PROMPT_PREFIX_SIGNATURE_CHARS
    ? raw.slice(0, PROMPT_PREFIX_SIGNATURE_CHARS)
    : raw;
  return `p${head.length}:${promptSignatureOf(head)}`;
}

function stripTruncationSuffix(text) {
  const s = String(text || "");
  for (const suffix of HOST_TRUNCATION_SUFFIXES) {
    if (s.endsWith(suffix)) {
      return { body: s.slice(0, s.length - suffix.length), hasMarker: true };
    }
  }
  return { body: s, hasMarker: false };
}

function parsePromptLengthFromSignature(signature) {
  const match = /^(\d+):/.exec(String(signature || ""));
  return match ? Number(match[1]) : 0;
}

function utf8ByteLength(text) {
  try {
    return new TextEncoder().encode(String(text || "")).length;
  } catch {
    return String(text || "").length;
  }
}

function messageIdOf(message) {
  if (!message || typeof message !== "object") return "";
  return String(message.id || message.item_id || message.itemId || message.message_id || message.messageId || "").trim();
}

function matchesTruncatedPrefix(rawText, { message = null, prefixSignature = "", signature = "", promptText = "" } = {}) {
  if (!prefixSignature) return false;
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return false;
  const expectedFull = String(promptText || "").trim();
  const expectedLen = expectedFull ? expectedFull.length : parsePromptLengthFromSignature(signature);
  const { body, hasMarker } = stripTruncationSuffix(trimmed);
  const cleanBody = body.trim();
  if (!cleanBody) return false;
  const explicitTruncated = Boolean(message?.truncated === true || hasMarker);
  const exactPrefixCap = cleanBody.length === PROMPT_PREFIX_SIGNATURE_CHARS
    && expectedLen > PROMPT_PREFIX_SIGNATURE_CHARS;
  const byteLen = utf8ByteLength(cleanBody);
  const nearHostByteCap = byteLen >= 19800 && byteLen <= 20100
    && (expectedLen > cleanBody.length || utf8ByteLength(expectedFull) > 20000);
  if (!explicitTruncated && !exactPrefixCap && !nearHostByteCap) {
    return false;
  }
  if (expectedFull && !expectedFull.startsWith(cleanBody)) {
    return false;
  }
  if (expectedLen > 0 && cleanBody.length >= expectedLen && !explicitTruncated) {
    return false;
  }
  return promptPrefixSignatureOf(cleanBody) === prefixSignature;
}

function turnStartMs(turn) {
  const value = turn?.started_at || turn?.startedAt || turn?.start_time;
  if (typeof value === "number") return value < 1e11 ? value * 1000 : value;
  const raw = String(value || "").trim();
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function turnMessageMatchesPromptExact(message, signature, promptText) {
  if (!message || String(message?.role || "") !== "user") return false;
  const text = String(message?.text || "").trim();
  if (!text) return false;
  if (signature && promptSignatureOf(text) === signature) return true;
  if (promptText && text === String(promptText).trim()) return true;
  return false;
}

function turnMessageMatchesTruncatedPrefix(message, signature, promptText, prefixSignature) {
  if (!message || String(message?.role || "") !== "user") return false;
  const text = String(message?.text || "").trim();
  if (!text) return false;
  return matchesTruncatedPrefix(text, { message, prefixSignature, signature, promptText });
}

// Saved dispatch receipts pin the identity of the one delivered prompt. A
// candidate (queue entry, view message/turn, or attributed turn) carrying a
// DIFFERENT non-empty value for any of these identifiers is a different
// prompt: attaching or attributing it would overwrite the saved receipts or
// adopt an unrelated turn's outcome. Empty on either side is not a conflict —
// older hosts may omit fields, and a candidate identified purely by text with
// no identifiers of its own cannot contradict the saved ones.
export function hasIdentifierConflict(saved, candidate) {
  for (const key of ["token", "turnId", "promptId", "messageId"]) {
    const a = String(saved?.[key] || "").trim();
    const b = String(candidate?.[key] || "").trim();
    if (a && b && a !== b) return true;
  }
  return false;
}

export function extractBaseline(view) {
  const turnIds = new Set();
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  for (const turn of turns) {
    const tid = turnIdOf(turn);
    if (tid) turnIds.add(String(tid));
  }
  const messages = Array.isArray(view?.messages) ? view.messages : [];
  for (const message of messages) {
    if (turnIdOf(message)) turnIds.add(turnIdOf(message));
  }
  const lastAssistant = [...messages].reverse().find(m => m?.role === "assistant");
  const lastTurn = turns.length > 0 ? turns[turns.length - 1] : null;
  return {
    turnIds,
    turnCount: turns.length,
    messageCount: messages.length,
    lastAssistantId: lastAssistant?.id ? String(lastAssistant.id) : "",
    lastMessageId: messageIdOf(messages.at(-1)),
    lastTurnId: lastTurn ? String(lastTurn.turn_id || lastTurn.turnId || "") : "",
    capturedAt: Date.now(),
  };
}

export function newBaselineSnapshot(promptText = "", promptMarker = "", options = {}) {
  const prompt = String(promptText || "");
  const now = options.dispatchedAtMs ?? Date.now();
  return {
    turnIds: new Set(),
    turnCount: 0,
    messageCount: 0,
    lastAssistantId: "",
    lastTurnId: "",
    promptCount: -1,
    assistantCount: -1,
    sentAtMs: now,
    dispatchedAtMs: now,
    freshSession: Boolean(options.freshSession),
    dispatchToken: String(options.dispatchToken || ""),
    promptText: prompt,
    promptMarker: String(promptMarker || ""),
    promptSignature: typeof promptMarker === "string" && promptMarker ? promptMarker : promptSignatureOf(prompt),
    promptPrefixSignature: typeof options.prefixSignature === "string" && options.prefixSignature
      ? options.prefixSignature
      : promptPrefixSignatureOf(prompt),
    trackedTurnId: String(options.trackedTurnId || "").trim(),
    receiptPromptId: String(options.receiptPromptId || "").trim(),
    receiptMessageId: String(options.receiptMessageId || "").trim(),
    baselineTurnIds: [],
    baselineMessageCount: 0,
  };
}

function formatTurnError(err) {
  if (!err) return "";
  if (typeof err === "string") return err.trim();
  if (typeof err === "object") {
    const msg = String(err.message || err.msg || err.detail || "").trim();
    const code = String(err.code || err.status_code || "").trim();
    if (code && msg) return `${code}: ${msg}`;
    return msg || code;
  }
  return String(err);
}

function newTurnErrorText(turn) {
  const err = turn?.error;
  if (!err) return "";
  const msg = typeof err === "string"
    ? err.trim()
    : String(err.message || err.msg || err.detail || err.text || "").trim();
  const code = String(err.code || err.statusCode || err.status_code || "").trim();
  if (code && msg) return `${code}: ${msg}`;
  return msg || code;
}

const BAD_TURN_STATES = new Set([
  "failed",
  "error",
  "errored",
  "aborted",
  "cancelled",
  "canceled",
  "timeout",
  "timed_out",
  "interrupted",
  "stopped",
  "killed",
  "denied",
  "refused",
  "rejected",
]);
const DONE_TURN_STATES = new Set(["completed", "complete", "done", "success", "succeeded", "finished", "ended", "ok"]);

function turnEndReasonValues(turn) {
  if (!turn || typeof turn !== "object") return [];
  const values = [
    turn.end_reason,
    turn.endReason,
    turn.outcome,
    turn.stop_reason,
    turn.stopReason,
    turn.termination_reason,
    turn.terminationReason,
    typeof turn.error === "object" ? (turn.error?.reason || turn.error?.code || turn.error?.kind) : "",
    turn.errorMessage,
  ];
  return values
    .map(value => String(value ?? "").trim().toLowerCase())
    .filter(Boolean);
}

function turnLifecycleState(turn) {
  if (!turn || typeof turn !== "object") return "";
  return String(turn?.status || "").trim().toLowerCase();
}

function turnExplicitlySucceeded(turn) {
  if (turnFailedState(turn)) return false;
  const raw = turnLifecycleState(turn);
  if (!raw) return false;
  return DONE_TURN_STATES.has(raw) || raw.startsWith("completed");
}

export function turnFailedState(turn) {
  for (const reason of turnEndReasonValues(turn)) {
    if (BAD_TURN_STATES.has(reason)) return reason;
  }
  const lifecycle = turnLifecycleState(turn);
  return BAD_TURN_STATES.has(lifecycle) ? lifecycle : "";
}

export function turnEndedNormally(turn) {
  if (turnFailedState(turn)) return false;
  if (!turnExplicitlySucceeded(turn)) return false;
  return Boolean(String(turn?.ended_at || turn?.endedAt || "").trim());
}

export const turnIdOf = row => String(row?.turnId || row?.turn_id || "").trim();

export function deliveryIdentity(row, message = false) {
  return {
    turnId: String(row?.trackedTurnId || turnIdOf(row)),
    promptId: String(row?.receiptPromptId || row?.promptId || row?.prompt_id || row?.prompt?.id || ""),
    messageId: message ? messageIdOf(row) : String(row?.receiptMessageId || row?.userMessageId || row?.user_message_id || row?.messageId || row?.message_id || ""),
    token: String(row?.dispatchToken || row?.dispatch_token || row?.token || row?.clientToken || row?.client_token || row?.meta?.dispatchToken || row?.meta?.dispatch_token || ""),
  };
}

export function indexSessionMessages(messages = []) {
  const byTurn = new Map();
  const users = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const id = turnIdOf(message);
    const entry = { message, index };
    if (id) {
      if (!byTurn.has(id)) byTurn.set(id, []);
      byTurn.get(id).push(entry);
    }
    if (message?.role === "user") users.push(entry);
  }
  return { messages, byTurn, users };
}

function assistantTexts(index, turnId, user) {
  const textOf = message => message?.role === "assistant" ? String(message.text || "").trim() : "";
  const belongs = index.byTurn.get(turnId) || [];
  const direct = belongs.map(({ message }) => textOf(message)).filter(Boolean);
  if (direct.length) return { texts: direct, attribution: "turn_id_direct", evidence: belongs.map(({ message }) => message) };
  if (user) {
    const texts = [];
    const evidence = [];
    for (let i = user.index + 1; i < index.messages.length; i += 1) {
      const message = index.messages[i];
      const id = turnIdOf(message);
      if (message?.role === "user" || (id && id !== turnId)) break;
      const text = textOf(message);
      if (text) texts.push(text);
      evidence.push(message);
    }
    return { texts, attribution: "bounded_after_user", evidence };
  }
  return { texts: [], attribution: "", evidence: belongs.map(({ message }) => message) };
}

const CLOCK_TOLERANCE_MS = 2000;

export function extractStageOutcome(view, baseline = null, eventSignals = null, index = indexSessionMessages(Array.isArray(view?.messages) ? view.messages : [])) {
  const empty = { hasError: false, errorMessage: "", outputText: "", summary: "", latestTurnId: "", hasNewActivity: false, verifiedNewTurn: false, attribution: "" };
  if (!baseline) return empty;
  const turns = Array.isArray(view?.turns) ? view.turns : [];
  const before = baseline.turnIds instanceof Set ? baseline.turnIds : new Set(baseline.baselineTurnIds || []);
  const sentAt = baseline.dispatchedAtMs || baseline.sentAtMs || 0;
  const identity = {
    turnId: baseline.trackedTurnId,
    messageId: baseline.receiptMessageId,
    promptId: baseline.receiptPromptId,
    token: baseline.dispatchToken,
  };
  const signature = baseline.promptSignature;
  const prefixSignature = baseline.promptPrefixSignature;
  const promptText = baseline.promptText;
  const exact = message => turnMessageMatchesPromptExact(message, signature, promptText);
  const prefix = message => turnMessageMatchesTruncatedPrefix(message, signature, promptText, prefixSignature);
  const ambiguous = () => ({ ...empty, hasNewActivity: true, deliveryUncertain: true, errorMessage: "找到多条可能属于本次投递的回合，请打开会话核对。" });
  const eligible = turn => {
    const start = turnStartMs(turn);
    return !before.has(turnIdOf(turn)) && !(start && sentAt && start < sentAt - CLOCK_TOLERANCE_MS);
  };
  const lastMessage = baseline.baselineLastMessageId ? index.messages.findIndex(message => messageIdOf(message) === baseline.baselineLastMessageId) : -1;
  const baselineBoundary = lastMessage >= 0
    ? lastMessage
    : (Number.isFinite(baseline.baselineMessageCount) && baseline.baselineMessageCount > 0 ? baseline.baselineMessageCount - 1 : -1);
  const candidateUser = turn => (index.byTurn.get(turnIdOf(turn)) || []).find(({ message }) => message?.role === "user");
  const identityScore = candidate => {
    if (hasIdentifierConflict(identity, candidate)) return 0;
    if (identity.turnId && identity.turnId === candidate.turnId) return 4;
    if (identity.messageId && identity.messageId === candidate.messageId) return 3;
    if (identity.promptId && identity.promptId === candidate.promptId) return 2;
    return identity.token && identity.token === candidate.token ? 1 : 0;
  };
  const candidates = [];
  for (const turn of turns) {
    const turnId = turnIdOf(turn);
    if (!turnId || before.has(turnId)) continue;
    const turnIdentity = deliveryIdentity(turn);
    const user = candidateUser(turn);
    const combined = user ? { ...turnIdentity, ...Object.fromEntries(Object.entries(deliveryIdentity(user.message, true)).filter(([, value]) => value)) } : turnIdentity;
    if (hasIdentifierConflict(identity, turnIdentity) || hasIdentifierConflict(identity, combined)) continue;
    const score = identityScore(combined);
    if (score) {
      candidates.push({ turn, user, score: score + 10 });
      continue;
    }
    if (!eligible(turn)) continue;
    const turnPrompt = String(turn?.promptText || turn?.prompt || "").trim();
    const pseudoMessage = { role: "user", text: turnPrompt };
    if (exact(user?.message) || exact(pseudoMessage) || (signature && (turn?.promptSignature || turn?.prompt_signature) === signature)) {
      candidates.push({ turn, user, score: 3 });
    } else if (prefix(user?.message) || prefix(pseudoMessage)) {
      candidates.push({ turn, user, score: 2 });
    }
  }

  const eligibleNewTurns = turns.filter(turn => turnIdOf(turn) && eligible(turn));
  const singleTurn = eligibleNewTurns.length === 1 ? eligibleNewTurns[0] : null;
  if (singleTurn && turnIdOf(singleTurn) && !hasIdentifierConflict(identity, deliveryIdentity(singleTurn))) {
    const eligibleUsers = index.users.filter(({ message, index: position }) => position > baselineBoundary && !turnIdOf(message)
      && !hasIdentifierConflict(identity, deliveryIdentity(message, true)));
    for (const user of eligibleUsers) {
      const score = identityScore(deliveryIdentity(user.message, true));
      if (score || exact(user.message) || prefix(user.message)) candidates.push({ turn: singleTurn, user, score: score ? score + 10 : (exact(user.message) ? 3 : 2) });
    }
    if (!candidates.length && turns.length === 1 && baseline.freshSession && sentAt && turnStartMs(singleTurn)
        && !index.users.length && !singleTurn.prompt && !singleTurn.promptText && !singleTurn.promptSignature && !singleTurn.prompt_signature) {
      candidates.push({ turn: singleTurn, score: 1 });
    }
  }

  candidates.sort((left, right) => right.score - left.score);
  let target = candidates[0];
  if (target) {
    const strongest = candidates.filter(candidate => candidate.score === target.score);
    const turnIds = new Set(strongest.map(candidate => turnIdOf(candidate.turn)));
    const userIndexes = new Set(strongest.filter(candidate => candidate.user).map(candidate => candidate.user.index));
    if (turnIds.size > 1 || userIndexes.size > 1) return ambiguous();
    target = strongest.find(candidate => candidate.user) || target;
  }
  if (!target && !signature && !prefixSignature && !promptText && !Object.values(identity).some(Boolean)) {
    const latest = turns.at(-1);
    if (latest && turnIdOf(latest) && eligible(latest)) target = { turn: latest, user: candidateUser(latest) };
  }
  if (!target) return empty;

  const { turn } = target;
  let { user } = target;
  const id = turnIdOf(turn);
  if (!user) {
    const untaggedUsers = index.users.filter(({ message, index: position }) =>
      position > baselineBoundary && !turnIdOf(message) && !hasIdentifierConflict(identity, deliveryIdentity(message, true)));
    const matchedUsers = untaggedUsers.filter(({ message }) =>
      identityScore({ ...deliveryIdentity(message, true), turnId: "" }) > 0 || exact(message) || prefix(message));
    if (matchedUsers.length === 1) user = matchedUsers[0];
    else if (!matchedUsers.length && untaggedUsers.length === 1 && singleTurn === turn) user = untaggedUsers[0];
  }
  const { texts, attribution, evidence } = assistantTexts(index, id, user);
  let outputText = texts.join("\n\n");
  let confidence = outputText ? attribution : "";
  if (!outputText && eventSignals?.latestTurnId === id && eventSignals?.lastAssistantText) {
    outputText = String(eventSignals.lastAssistantText).trim();
    confidence = eventSignals.attribution || "fallback_last_assistant";
  } else if (!outputText && singleTurn === turn && index.users.length === 0 && (target.score > 10 || baseline.freshSession)) {
    const tail = [...index.messages].reverse().find(message => message?.role === "assistant" && !turnIdOf(message) && String(message.text || "").trim());
    if (tail && [...index.byTurn.keys()].every(other => other === id)) {
      outputText = String(tail.text).trim();
      confidence = "fallback_last_assistant";
    }
  }
  const failure = turnFailedState(turn);
  const ended = turnEndedNormally(turn);
  const associatedError = (index.byTurn.get(id) || []).find(({ message }) => message?.errorCode)?.message;
  const eventError = eventSignals?.errorTurnId === id ? formatTurnError(eventSignals.error) : "";
  const errors = [newTurnErrorText(turn), eventError, associatedError && String(associatedError.text || associatedError.errorCode), failure && `回合结束状态：${failure}`].filter(Boolean);
  const errorMessage = [...new Set(errors)].join("；");
  const newest = turns.at(-1) === turn && (user ? index.users.every(entry => entry.index <= user.index) : !index.users.length);
  const sessionModel = newest ? (view?.session?.model || view?.session?.model_id) : "";
  const observedModel = turn.model_id || turn.modelId || turn.model || user?.message?.model || sessionModel || "";
  const actualModel = typeof observedModel === "string" ? observedModel : observedModel.id || observedModel.name || "";
  return {
    hasError: Boolean(errorMessage), errorMessage, outputText, attribution: confidence,
    truncated: Boolean(view?.truncated || turn.truncated || evidence.some(message => message?.role === "assistant" && (message.truncated || stripTruncationSuffix(message.text).hasMarker))),
    tools: evidence.filter(message => !turnIdOf(message) || turnIdOf(message) === id).flatMap(message => Array.isArray(message?.toolCalls) ? message.toolCalls : []),
    actualModel, latestTurnId: id, hasNewActivity: true, verifiedNewTurn: true,
    terminal: Boolean(failure || ended), succeeded: ended && !errorMessage,
    summary: outputText ? truncateText(outputText, 2200) : (errorMessage || "（本阶段未产生文本回复）"),
  };
}

export function matchQueuedDelivery(prompts, baseline) {
  const rows = [prompts?.active, ...(prompts?.queued || []), ...(prompts?.items || [])].filter(row => row && typeof row === "object");
  const saved = { turnId: baseline.trackedTurnId, messageId: baseline.receiptMessageId, promptId: baseline.receiptPromptId, token: baseline.dispatchToken };
  const matches = new Map();
  for (const row of rows) {
    const text = typeof row.content === "string" ? row.content : Array.isArray(row.content)
      ? row.content.map(part => typeof part === "string" ? part : part?.text || "").join("\n") : "";
    const user = { role: "user", text: row.text || row.prompt || row.message || text, truncated: row.truncated };
    const identity = deliveryIdentity(row);
    if (hasIdentifierConflict(saved, identity) || (identity.turnId && baseline.turnIds?.has(identity.turnId))) continue;
    const ids = Object.values(identity).filter(Boolean);
    const pinned = Object.keys(saved).some(key => saved[key] && saved[key] === identity[key]) || (baseline.legacyReceiptId && ids.includes(baseline.legacyReceiptId));
    const start = turnStartMs(row) || Date.parse(row.createdAt || row.created_at || "");
    const afterDispatch = !baseline.dispatchedAtMs || (start && start >= baseline.dispatchedAtMs - CLOCK_TOLERANCE_MS);
    const full = turnMessageMatchesPromptExact(user, baseline.promptSignature, baseline.promptText) || (baseline.promptSignature && (row.promptSignature || row.prompt_signature || row.signature) === baseline.promptSignature);
    const score = pinned ? 3 : afterDispatch ? (full ? 2 : Number(turnMessageMatchesTruncatedPrefix(user, baseline.promptSignature, baseline.promptText, baseline.promptPrefixSignature))) : 0;
    if (!score) continue;
    const key = ids.length ? JSON.stringify(identity) : row;
    matches.set(key, { identity, score });
  }
  const ordered = [...matches.values()].sort((left, right) => right.score - left.score);
  return ordered[0] && ordered[1]?.score !== ordered[0].score ? ordered[0].identity : null;
}
