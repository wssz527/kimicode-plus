import { generateId } from "../model/config.js";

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

  async function loadAuditLog() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_AUDIT_KEY);
      if (isDisposed()) return;
      state.auditLog = Array.isArray(saved) ? fitAuditLog(saved.slice(0, AUDIT_LIMIT).filter(Boolean).map(sanitize)) : [];
    } catch (error) {
      if (isDisposed()) return;
      ctx.log?.("warn", `读取提醒记录失败：${errorText(error)}`);
      state.auditError = "读取提醒记录失败。";
    }
    bump("tabs", "logs");
  }

  function persist(snapshot) {
    if (!ctx?.storage?.set) return Promise.resolve(false);
    const write = pendingWrite.then(async () => {
      try {
        await ctx.storage.set(STORAGE_AUDIT_KEY, snapshot);
        if (!isDisposed() && state.auditError) {
          state.auditError = "";
          bump("logs");
        }
        return true;
      } catch (error) {
        ctx.log?.("warn", `保存提醒记录失败：${errorText(error)}`);
        if (!isDisposed()) {
          state.auditError = "提醒记录保留在当前窗口，暂未写入本地。";
          bump("logs");
        }
        return false;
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
    await persist(state.auditLog);
  }

  async function clearAuditLog() {
    if (isDisposed()) return;
    const previous = state.auditLog;
    const empty = [];
    state.auditLog = empty;
    bump("tabs", "logs");
    const saved = await persist(empty);
    if (isDisposed()) return;
    if (saved) setNotice("ok", "已清空推送与播音记录。");
    else {
      state.auditLog = fitAuditLog([...state.auditLog, ...previous]);
      bump("tabs", "logs");
      setNotice("error", "清空提醒记录失败，已有记录仍可查看。");
    }
  }

  return { loadAuditLog, appendAudit, clearAuditLog };
}
