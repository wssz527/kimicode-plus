import { generateId } from "../model/config.js";
import { same, updateStoredValue } from "../../../build/shared/storage.js";

const STORAGE_AUDIT_KEY = "notifier.auditLog";
export const AUDIT_LIMIT = 30;
const AUDIT_BYTE_LIMIT = 28 * 1024;
const encoder = new TextEncoder();

function fitAuditLog(entries) {
  const log = entries.slice(0, AUDIT_LIMIT);
  while (encoder.encode(JSON.stringify(log)).length >= AUDIT_BYTE_LIMIT) log.pop();
  return log;
}

export function createAuditStore({ ctx, state, isDisposed, bump, errorText, setNotice }) {
  let pendingWrite = Promise.resolve();
  let savedLog = [];
  const sanitize = entry => ({
    id: errorText(entry.id || generateId("log")),
    at: Number(entry.at) || Date.now(),
    estimated: Boolean(entry.estimated),
    kind: errorText(entry.kind || "webhook"),
    event: errorText(entry.event || "test"),
    target: errorText(entry.target || "--"),
    status: errorText(entry.status || "ok"),
    detail: entry.detail ? errorText(entry.detail) : "",
  });
  const normalizeLog = raw => Array.isArray(raw)
    ? fitAuditLog(raw.slice(0, AUDIT_LIMIT).filter(Boolean).map(sanitize))
    : [];

  function mergeLogs(base, local, remote) {
    const baseLog = normalizeLog(base);
    const localLog = normalizeLog(local);
    const remoteLog = normalizeLog(remote);
    if (same(localLog, baseLog)) return remoteLog;
    if (same(remoteLog, baseLog)) return localLog;
    const baseIds = new Set(baseLog.map(entry => entry.id));
    const localIds = new Set(localLog.map(entry => entry.id));
    const retained = remoteLog.filter(entry => !baseIds.has(entry.id) || localIds.has(entry.id));
    const retainedIds = new Set(retained.map(entry => entry.id));
    const added = localLog.filter(entry => !baseIds.has(entry.id) && !retainedIds.has(entry.id));
    return fitAuditLog([...added, ...retained]);
  }

  async function loadAuditLog() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_AUDIT_KEY);
      if (isDisposed()) return;
      savedLog = normalizeLog(saved);
      state.auditLog = savedLog;
    } catch (error) {
      if (isDisposed()) return;
      ctx.log?.("warn", `读取提醒记录失败：${errorText(error)}`);
      state.auditError = "读取提醒记录失败。";
    }
    bump("tabs", "logs");
  }

  function persistSnapshot(snapshot) {
    if (!ctx?.storage?.set) return Promise.resolve(snapshot);
    const write = pendingWrite.then(async () => {
      try {
        const saved = await updateStoredValue(
          ctx.storage,
          STORAGE_AUDIT_KEY,
          current => mergeLogs(savedLog, snapshot, current),
          { fallback: savedLog },
        );
        savedLog = normalizeLog(saved);
        if (state.auditLog === snapshot) state.auditLog = savedLog;
        if (!isDisposed() && state.auditError) {
          state.auditError = "";
          bump("logs");
        }
        return savedLog;
      } catch (error) {
        ctx.log?.("warn", `保存提醒记录失败：${errorText(error)}`);
        if (!isDisposed()) {
          state.auditError = "提醒记录保留在当前窗口，暂未写入本地。";
          bump("logs");
        }
        return null;
      }
    });
    pendingWrite = write;
    return write;
  }

  async function appendAudit(entry) {
    if (isDisposed()) return;
    const item = sanitize(entry);
    state.auditLog = fitAuditLog([item, ...state.auditLog]);
    bump("tabs", "logs");
    await persistSnapshot(state.auditLog);
  }

  async function clearAuditLog() {
    if (isDisposed()) return;
    const previous = state.auditLog;
    const empty = [];
    state.auditLog = empty;
    bump("tabs", "logs");
    const saved = await persistSnapshot(empty);
    if (isDisposed()) return;
    if (saved) {
      if (state.auditLog === empty) state.auditLog = saved;
      if (!same(saved, empty)) bump("tabs", "logs");
      setNotice("ok", "已清空推送与播音记录。");
    }
    else {
      const currentIds = new Set(state.auditLog.map(entry => entry.id));
      state.auditLog = fitAuditLog([...state.auditLog, ...previous.filter(entry => !currentIds.has(entry.id))]);
      bump("tabs", "logs");
      setNotice("error", "清空提醒记录失败，已有记录仍可查看。");
    }
  }

  return { loadAuditLog, appendAudit, clearAuditLog };
}
