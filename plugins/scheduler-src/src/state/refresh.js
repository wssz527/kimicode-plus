const EVENT_DELAY_MS = 40;
const REQUEST_TIMEOUT_MS = 10_000;

export function createScheduleRefresh({ service, state, canRefresh, notify }) {
  let active = null;
  let scheduled = null;
  let pending = false;
  let controller;
  let disposed = false;

  async function read() {
    const filter = state.runFilterTaskId;
    const request = new AbortController();
    controller = request;
    let timeout;
    try {
      const [tasks, runs] = await Promise.race([
        service.read(filter, request.signal),
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error("读取定时任务和运行记录超时，请刷新重试。"));
            request.abort();
          }, REQUEST_TIMEOUT_MS);
        }),
      ]);
      if (disposed) return;
      state.error = "";
      state.tasks = Array.isArray(tasks?.items) ? tasks.items : [];
      state.kapConnected = Boolean(tasks?.kapConnected);
      state.kapReason = tasks?.kapReason || "";
      state.runningTaskIds = Array.isArray(tasks?.runningTaskIds) ? tasks.runningTaskIds : [];
      state.unreadCount = Number(tasks?.unreadCount || 0);
      const prefs = tasks?.prefs || {};
      state.prefs = {
        autoMarkRead: Boolean(prefs.autoMarkRead),
        maxConcurrent: typeof prefs.maxConcurrent === "number" && prefs.maxConcurrent >= 1 ? prefs.maxConcurrent : 2,
        minQuotaPercent: typeof prefs.minQuotaPercent === "number" && prefs.minQuotaPercent >= 0 ? prefs.minQuotaPercent : 10,
      };
      state.autoAttach = tasks?.autoAttach && typeof tasks.autoAttach === "object" ? tasks.autoAttach : null;
      if (filter === state.runFilterTaskId) state.runs = Array.isArray(runs?.items) ? runs.items : [];
      else pending = true;
    } catch (error) {
      if (disposed) return;
      state.error = error instanceof Error ? error.message : String(error);
    } finally {
      clearTimeout(timeout);
      if (!disposed) {
        state.loading = false;
        notify();
      }
    }
  }

  function refresh() {
    if (disposed || !canRefresh()) return Promise.resolve();
    clearTimeout(scheduled);
    scheduled = null;
    pending = true;
    if (!active) {
      active = Promise.resolve().then(async () => {
        while (pending && !disposed && canRefresh()) {
          pending = false;
          await read();
        }
      }).finally(() => { active = null; });
    }
    return active;
  }

  function schedule() {
    if (disposed || !canRefresh() || scheduled !== null) return;
    scheduled = setTimeout(() => void refresh(), EVENT_DELAY_MS);
  }

  function dispose() {
    disposed = true;
    pending = false;
    clearTimeout(scheduled);
    controller?.abort();
  }
  return { refresh, schedule, dispose };
}
