const GIT_CHECK_TIMEOUT_MS = 6500;

export async function checkWorkspace(request, cwd, signal, timeoutMs = GIT_CHECK_TIMEOUT_MS) {
  if (!/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(cwd)) return { kind: "unknown", error: "请填写可访问的项目绝对路径" };
  if (signal?.aborted) return { kind: "unknown", error: "检查已取消" };
  const controller = new AbortController();
  let timer;
  let onAbort;
  try {
    const status = await Promise.race([
      Promise.resolve().then(() => request("schedule.checkGit", { cwd }, { signal: controller.signal })),
      new Promise(resolve => {
        onAbort = () => {
          resolve({ error: "检查已取消" });
          controller.abort();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        timer = setTimeout(() => {
          resolve({ error: "Git 工作区检查超时" });
          controller.abort();
        }, timeoutMs);
      }),
    ]);
    if (status?.error || typeof status?.isGitRepo !== "boolean" || typeof status?.clean !== "boolean") {
      return { kind: "unknown", error: status?.error || "核心未返回可核对的 Git 状态" };
    }
    if (!status.clean) return status.isGitRepo ? { ...status, kind: "dirty" } : { kind: "unknown", error: "核心返回的 Git 状态不一致" };
    return { ...status, kind: status.isGitRepo ? "clean" : "outside-git" };
  } catch (error) {
    return { kind: "unknown", error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export function createWorkspaceCheck(request, onChange) {
  let current = null;
  function invalidate() {
    if (!current) return;
    clearTimeout(current.timer);
    current.controller.abort();
    current = null;
  }
  function start(entry) {
    clearTimeout(entry.timer);
    entry.promise = checkWorkspace(request, entry.cwd, entry.controller.signal).then(status => {
      if (entry !== current) return null;
      entry.status = status;
      onChange();
      return { cwd: entry.cwd, status };
    });
    return entry.promise;
  }
  function schedule(cwd, delay = 0) {
    invalidate();
    if (cwd === null) return;
    const entry = { cwd, status: null, controller: new AbortController(), timer: null, promise: null };
    current = entry;
    if (delay) entry.timer = setTimeout(() => void start(entry), delay);
    else void start(entry);
    onChange();
  }
  return {
    schedule,
    async ensure(cwd, { revalidate = false } = {}) {
      if (current?.cwd !== cwd || (revalidate && current.status)) schedule(cwd);
      const entry = current;
      return entry.promise || start(entry);
    },
    status: () => current?.status || null,
    pending: () => current !== null && current.status === null,
    dispose: invalidate,
  };
}

export const requiresWorkspaceConfirmation = status => status?.kind === "dirty" || status?.kind === "unknown";

export function workspaceRiskKey(status) {
  return JSON.stringify([status?.kind, status?.error, status?.dirtyCount, status?.sample]);
}
