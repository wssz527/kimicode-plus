const MAX_SESSIONS = 128;
const MAX_MESSAGES = 128;
const MAX_CALLS = 32;

const EDIT_TOOLS = new Set([
  'edit', 'editfile', 'edit_file', 'multiedit', 'multi_edit',
  'write', 'writefile', 'write_file', 'createfile', 'create_file',
  'strreplace', 'str_replace', 'strreplacefile', 'str_replace_file',
  'replaceinfile', 'replace_in_file', 'replacefilecontent', 'replace_file_content',
]);
const SUCCESS_STATUSES = new Set(['completed', 'complete', 'succeeded', 'success', 'done', 'ok']);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;
const outputFailed = (o) => isObj(o) && (
  o.isError === true || o.is_error === true || o.ok === false || o.success === false ||
  (o.error != null && o.error !== false && o.error !== '')
);

function cleanParts(str) {
  const parts = [];
  for (const seg of str.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    parts.push(seg);
  }
  return parts;
}

function normAbs(raw) {
  if (!nonEmpty(raw) || raw !== raw.trim() || raw.includes('\0')) return null;
  const s = raw.replace(/\\/g, '/');
  let root, rest;
  if (/^[A-Za-z]:(\/|$)/.test(s)) { root = s[0].toLowerCase() + ':/'; rest = s.slice(2); }
  else if (s.startsWith('/') && !s.startsWith('//')) { root = '/'; rest = s.slice(1); }
  else return null;
  const parts = cleanParts(rest);
  return parts ? { root, parts, key: root + parts.join('/') } : null;
}

function normFile(cwdAbs, raw) {
  if (!nonEmpty(raw) || raw !== raw.trim() || raw.includes('\0')) return null;
  if (cwdAbs.root === '/' && raw.includes('\\')) return null;
  const s = raw.replace(/\\/g, '/');
  if (!s.startsWith('/') && !/^[A-Za-z]:/.test(s)) {
    const parts = cleanParts(s);
    return parts && parts.length ? parts.join('/') : null;
  }
  const abs = normAbs(s);
  if (!abs || abs.root !== cwdAbs.root || abs.parts.length <= cwdAbs.parts.length) return null;
  return cwdAbs.parts.every((p, i) => abs.parts[i] === p) ? abs.parts.slice(cwdAbs.parts.length).join('/') : null;
}

function nonMain(obj) {
  const agent = isObj(obj.agent) ? obj.agent.id ?? obj.agent.name : obj.agent;
  return [obj.agentId, obj.agent_id, agent].some(v => v != null && v !== '' && v !== 'main');
}

function currentTurnId(turns) {
  if (!Array.isArray(turns) || !turns.length || turns.length > 4096) return null;
  const ids = new Set(), ordinals = new Set();
  let bestId = null, bestOrd = -Infinity;
  for (const t of turns) {
    if (!isObj(t) || nonMain(t) || !Number.isSafeInteger(t.ordinal) || t.ordinal < 0) return null;
    const rawIds = [t.turn_id, t.id, t.turnId].filter((v) => v !== undefined && v !== null);
    if (!rawIds.length || !nonEmpty(rawIds[0]) || !rawIds.every((v) => v === rawIds[0])) return null;
    if (ids.has(rawIds[0]) || ordinals.has(t.ordinal)) return null;
    ids.add(rawIds[0]);
    ordinals.add(t.ordinal);
    if (t.ordinal > bestOrd) { bestOrd = t.ordinal; bestId = rawIds[0]; }
  }
  return bestId;
}

function collectFiles(view, cwdAbs) {
  const files = new Set();
  const turnId = currentTurnId(view.turns);
  if (!turnId || !Array.isArray(view.messages)) return files;
  const calls = new Map();
  for (const msg of view.messages.slice(-MAX_MESSAGES)) {
    if (!isObj(msg) || msg.turnId !== turnId || msg.role !== 'assistant') continue;
    if (nonMain(msg) || (msg.turn_id && msg.turn_id !== turnId)) continue;
    if (!Array.isArray(msg.toolCalls)) continue;
    for (const call of msg.toolCalls.slice(-MAX_CALLS)) {
      if (!isObj(call) || !nonEmpty(call.id)) continue;
      // An ambiguous ID may belong to a failed or unrelated invocation.
      calls.set(call.id, calls.has(call.id) ? null : call);
    }
  }
  for (const call of calls.values()) {
    if (!call || typeof call.name !== 'string' || typeof call.status !== 'string') continue;
    if (!EDIT_TOOLS.has(call.name.toLowerCase()) || !SUCCESS_STATUSES.has(call.status.toLowerCase())) continue;
    if (nonMain(call) || call.taskId || call.task_id || [call.exitCode, call.output?.exitCode, call.output?.exit_code].some(n => n != null && n !== 0) || outputFailed(call) || outputFailed(call.output) || !isObj(call.input)) continue;
    if ([call.state, call.output?.status].some(v => v && !SUCCESS_STATUSES.has(String(v).toLowerCase()))) continue;
    const paths = [call.input.path, call.input.file_path].filter((v) => v !== undefined && v !== null);
    if (!paths.length || !nonEmpty(paths[0]) || paths[0].length > 4096 || !paths.every((v) => v === paths[0])) continue;
    const rel = normFile(cwdAbs, paths[0]);
    if (rel) files.add(rel);
  }
  return files;
}

export function parallelEdits(rows) {
  const result = new Map();
  if (!Array.isArray(rows) || !rows.length) return result;
  const bySession = new Map();
  for (const row of rows.slice(-MAX_SESSIONS)) {
    if (!isObj(row) || !nonEmpty(row.sessionId)) continue;
    bySession.delete(row.sessionId);
    const cwdAbs = normAbs(row.cwd), view = row.view;
    if (!cwdAbs || !isObj(view) || !isObj(view.session) || view.session.id !== row.sessionId) continue;
    const files = collectFiles(view, cwdAbs);
    if (view.session.cwd && view.session.cwd !== row.cwd) continue;
    if (files.size) bySession.set(row.sessionId, { cwdKey: cwdAbs.key, files });
  }
  const byCwd = new Map();
  for (const [sessionId, entry] of bySession) {
    let group = byCwd.get(entry.cwdKey);
    if (!group) byCwd.set(entry.cwdKey, group = { sessions: [], counts: new Map() });
    group.sessions.push([sessionId, entry.files]);
    for (const f of entry.files) group.counts.set(f, (group.counts.get(f) ?? 0) + 1);
  }
  for (const group of byCwd.values()) {
    for (const [sessionId, files] of group.sessions) {
      let overlap = 0;
      for (const f of files) if (group.counts.get(f) > 1) overlap++;
      if (overlap > 0) result.set(sessionId, overlap);
    }
  }
  return result;
}
