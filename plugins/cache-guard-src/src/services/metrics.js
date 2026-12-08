export function coreRequest(ctx, action, params, signal) {
  return Promise.resolve().then(() => {
    if (signal?.aborted) throw signal.reason;
    return ctx.core.request(action, params, signal ? { signal } : undefined);
  });
}

export async function timedRead(ctx, action, params, signal) {
  const timeout = setTimeout(() => signal.abort(new Error("读取超时，请重试。")), 12_000);
  let onAbort;
  try {
    return await Promise.race([
      coreRequest(ctx, action, params, signal.signal),
      new Promise((_, reject) => {
        onAbort = () => reject(signal.signal.reason);
        if (signal.signal.aborted) onAbort();
        else signal.signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    signal.signal.removeEventListener("abort", onAbort);
  }
}

export const readings = {
  summary: { action: "cache.summary", delay: 350, label: "缓存概览" },
  sessions: { action: "cache.sessions", params: { limit: 20 }, delay: 750, label: "会话缓存" },
  history: { action: "cache.history", delay: 1200, label: "用量趋势" },
  retention: { action: "cache.retention", delay: 3000, label: "缓存有效期" },
  receipts: { action: "cache.receipts", params: { limit: 20 }, delay: 350, label: "保活与续跑记录" },
  policy: { action: "automation.get", label: "自动化策略" },
  recovery: { action: "recovery.get", label: "续跑状态" },
};

export function cacheChanges(event) {
  if (event?.changed === false || event?.type === "heartbeat" || event?.type === "cache.heartbeat") return [];
  const changed = Array.isArray(event?.changed) ? event.changed : [event?.type];
  const keys = new Set();
  for (const item of changed) {
    switch (String(item ?? "").replace(/^cache[.:]/, "")) {
      case "summary": case "quota": keys.add("summary"); break;
      case "sessions": case "session": keys.add("sessions"); break;
      case "history": keys.add("history"); break;
      case "retention": keys.add("retention"); break;
      case "receipt": case "receipts": keys.add("receipts"); break;
      default:
        keys.add("summary");
        keys.add("sessions");
        keys.add("history");
        keys.add("retention");
    }
  }
  return keys;
}

export function subscribe(ctx, scope, listener) {
  try {
    return ctx.events?.on?.(scope, listener);
  } catch (cause) {
    ctx.log?.("warn", `订阅 ${scope} 事件失败：${String(cause)}`);
  }
}
