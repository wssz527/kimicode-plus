export function requestWithTimeout(core, action, params = {}, { timeoutMs = 15_000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.aborted ? signal.reason : timeout.reason);
  if (signal?.aborted) abort();
  signal?.addEventListener("abort", abort, { once: true });
  timeout.addEventListener("abort", abort, { once: true });

  let onAbort;
  const cancelled = new Promise((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    if (controller.signal.aborted) onAbort();
    else controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const request = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();
    return core.request(action, params, { signal: controller.signal });
  });
  return Promise.race([request, cancelled]).finally(() => {
    controller.signal.removeEventListener("abort", onAbort);
    signal?.removeEventListener("abort", abort);
    timeout.removeEventListener("abort", abort);
  });
}
