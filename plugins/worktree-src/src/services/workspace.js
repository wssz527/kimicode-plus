export function errorMessage(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err;
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

export function isCoreDisconnectedError(err) {
  const code = String(err?.code || "").toUpperCase();
  const status = Number(err?.status || 0);
  if (code === "PLUGIN_CORE_UNAVAILABLE" || code === "PLUGIN_SANDBOX_DISPOSED") return true;
  if (status === 503) return true;
  const msg = errorMessage(err).toLowerCase();
  return msg.includes("核心服务尚未就绪") || msg.includes("econnrefused") || msg.includes("failed to fetch");
}
export async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.max(1, Math.min(limit, items.length));
  const runners = [];
  for (let i = 0; i < count; i += 1) {
    runners.push((async () => {
      while (cursor < items.length) {
        const idx = cursor;
        cursor += 1;
        results[idx] = await worker(items[idx], idx);
      }
    })());
  }
  await Promise.all(runners);
  return results;
}

export function createWorkspaceReader(ctx) {
  const pending = new Set();

  async function request(action, params) {
    const controller = new AbortController();
    pending.add(controller);
    let stop;
    const interrupted = new Promise((_, reject) => {
      stop = () => reject(new Error(controller.signal.reason || "读取已取消"));
      controller.signal.addEventListener("abort", stop, { once: true });
    });
    const timeout = setTimeout(() => controller.abort("读取超时，请重试"), 15_000);
    try {
      return await Promise.race([interrupted, ctx.core.request(action, params, { signal: controller.signal })]);
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", stop);
      pending.delete(controller);
    }
  }

  async function readWorktrees(task, includeStatus) {
    try {
      const data = await request("workspace.worktrees", { path: task.queryPath, includeStatus });
      if (typeof data?.isGitRepo !== "boolean") throw new Error("宿主未返回仓库读取结果");
      return { ok: true, includeStatus, data };
    } catch (err) {
      return { ok: false, includeStatus, errorCode: String(err?.code || ""), errorMessage: errorMessage(err) };
    }
  }

  return {
    request,
    readWorktrees,
    dispose() { for (const controller of pending) controller.abort("读取已取消"); },
  };
}
