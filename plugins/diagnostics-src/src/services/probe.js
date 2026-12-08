import { normalizeProbeResult, probeStorageKey } from "../model/normalize.js";

const PROBE_TIMEOUT_MS = 8_000;
const BATCH_TIMEOUT_MS = 90_000;
const PROBE_ALL_CONCURRENCY = 2;

function recordStatus(name, cwd, status, error = "", latencyMs = 0) {
  return { name, cwd, status, ok: false, probedAt: Date.now(), latencyMs, toolCount: null, output: "", error };
}

export function createProbeRunner({ request, redactor, serviceTimeoutMs = PROBE_TIMEOUT_MS, batchTimeoutMs = BATCH_TIMEOUT_MS }) {
  const pending = new Map();
  let batch = null;
  let disposed = false;

  async function probe(name, cwd, { enabled = true, signal, onStart } = {}) {
    const key = probeStorageKey(cwd, name);
    if (disposed || signal?.aborted) return recordStatus(name, cwd, "cancelled");
    if (!name || !enabled || pending.has(key)) return recordStatus(name, cwd, "skipped");

    const controller = new AbortController();
    const cancel = () => controller.abort("cancelled");
    const timeout = setTimeout(() => controller.abort("timeout"), serviceTimeoutMs);
    signal?.addEventListener("abort", cancel, { once: true });
    const start = performance.now();
    let onAbort;
    const stopped = new Promise(resolve => {
      onAbort = () => {
        const reason = controller.signal.reason;
        const elapsed = Math.round(performance.now() - start);
        const latencyMs = reason === "timeout" ? Math.max(1, elapsed) : Math.max(0, elapsed);
        resolve(recordStatus(
          name,
          cwd,
          reason,
          reason === "timeout" ? `连接超过 ${serviceTimeoutMs / 1000} 秒，测试超时` : "测试已取消",
          latencyMs,
        ));
      };
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    pending.set(key, cancel);
    try {
      onStart?.();
      if (controller.signal.aborted) return await stopped;
      const response = Promise.resolve().then(() => request("mcp.test", cwd ? { name, cwd } : { name }, { signal: controller.signal }));
      const completed = response.then(
        data => normalizeProbeResult(name, cwd, data, performance.now() - start, null, redactor),
        error => normalizeProbeResult(name, cwd, null, performance.now() - start, error, redactor),
      );
      return await Promise.race([stopped, completed]);
    } finally {
      clearTimeout(timeout);
      controller.signal.removeEventListener("abort", onAbort);
      signal?.removeEventListener("abort", cancel);
      pending.delete(key);
    }
  }

  async function probeAll(servers, cwd, update) {
    if (disposed || batch) return null;
    const targets = [...new Map(servers.map(server => [server.name, server])).values()];
    const controller = new AbortController();
    batch = controller;
    const timeout = setTimeout(() => controller.abort(), batchTimeoutMs);
    const stats = { passed: 0, failed: 0, timeout: 0, skipped: 0, cancelled: 0, total: targets.length, done: 0 };
    let cursor = 0;
    async function worker() {
      while (cursor < targets.length && !controller.signal.aborted) {
        const server = targets[cursor++];
        const result = await probe(server.name, cwd, {
          enabled: server.enabled !== false && server.status !== "disabled",
          signal: controller.signal,
          onStart: () => update({ ...stats }),
        });
        stats[result.status] += 1;
        stats.done += 1;
        update({ ...stats }, result);
      }
    }
    try {
      update({ ...stats });
      await Promise.all(Array.from({ length: Math.min(targets.length, PROBE_ALL_CONCURRENCY) }, worker));
      stats.cancelled += targets.length - cursor;
      stats.done = stats.total;
      return { ...stats };
    } finally {
      clearTimeout(timeout);
      batch = null;
    }
  }

  return {
    pending,
    probe,
    probeAll,
    cancel: (cwd, name) => pending.get(probeStorageKey(cwd, name))?.(),
    cancelBatch: () => batch?.abort(),
    dispose() {
      disposed = true;
      batch?.abort();
      for (const cancel of pending.values()) cancel();
    },
  };
}
