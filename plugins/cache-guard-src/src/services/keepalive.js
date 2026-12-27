import { matchesKeepAliveLeaseView } from "../model/policy.js";
import { coreRequest, timedRead } from "./metrics.js";

const VIEW_TTL_MS = 10_000;
const VIEW_CAPACITY = 64;

export function createKeepAliveService(ctx) {
  const views = new Map();
  const reads = new Map();
  const writes = new Set();
  const writeGenerations = new Map();
  let listRead = null;
  let writeSeq = 0;
  let disposed = false;

  function prune(now) {
    for (const [id, entry] of views) {
      if (now - entry.fetchedAt >= VIEW_TTL_MS) views.delete(id);
    }
  }

  function publish(id, view) {
    if (disposed || !id || !view || typeof view !== "object" || view.sessionId !== id || typeof view.effectiveEnabled !== "boolean") return;
    const now = Date.now();
    prune(now);
    views.delete(id);
    views.set(id, { view, fetchedAt: now });
    if (views.size > VIEW_CAPACITY) views.delete(views.keys().next().value);
    return view;
  }

  function peek(id) {
    prune(Date.now());
    return views.get(id)?.view;
  }

  function acceptLive(id, view) {
    const accepted = publish(id, view);
    if (accepted) {
      const pending = reads.get(id);
      if (pending) {
        reads.delete(id);
        pending.controller.abort();
      }
    }
    return accepted;
  }

  function read(id, force = false) {
    if (disposed || !id) return Promise.resolve();
    const cached = peek(id);
    if (!force && cached) return Promise.resolve(cached);
    if (reads.has(id)) return reads.get(id).promise;
    const request = { controller: new AbortController() };
    request.promise = timedRead(ctx, "keepalive.session.get", { id }, request.controller).then(view => {
      if (reads.get(id) !== request) return peek(id);
      const accepted = publish(id, view);
      if (!accepted) throw new Error("核心没有返回当前会话的保活状态。");
      return accepted;
    }, cause => {
      if (reads.get(id) !== request) return peek(id);
      throw cause;
    }).finally(() => {
      if (reads.get(id) === request) reads.delete(id);
    });
    reads.set(id, request);
    return request.promise;
  }

  function list() {
    if (disposed) return Promise.resolve([]);
    if (listRead) return listRead.promise;
    const request = { controller: new AbortController() };
    request.promise = timedRead(ctx, "keepalive.list", {}, request.controller).then(res => {
      if (disposed) return [];
      return Array.isArray(res?.items) ? res.items : [];
    }).finally(() => {
      if (listRead === request) listRead = null;
    });
    listRead = request;
    return request.promise;
  }

  async function setMode(id, mode, options) {
    const controller = new AbortController();
    const gen = ++writeSeq;
    writeGenerations.delete(id);
    writeGenerations.set(id, gen);
    if (writeGenerations.size > VIEW_CAPACITY * 4) writeGenerations.delete(writeGenerations.keys().next().value);
    writes.add(controller);
    try {
      const opts = typeof options === "number"
        ? { targetCount: options }
        : (options && typeof options === "object" ? options : {});
      const payload = { id, mode };
      if (opts.targetCount !== undefined) payload.targetCount = opts.targetCount;
      if (opts.durationMinutes !== undefined) payload.durationMinutes = opts.durationMinutes;
      if (opts.untilAt !== undefined && opts.untilAt !== "") payload.untilAt = opts.untilAt;
      if (opts.allowWallet !== undefined) payload.allowWallet = Boolean(opts.allowWallet);
      if (opts.pinned !== undefined) payload.pinned = Boolean(opts.pinned);
      if (opts.pinnedDurationMinutes !== undefined) payload.pinnedDurationMinutes = opts.pinnedDurationMinutes;
      const previous = views.get(id);
      const view = await coreRequest(ctx, "keepalive.session.set", payload, controller.signal);
      if (disposed || writeGenerations.get(id) !== gen) return;
      const latest = views.get(id);
      if (latest && latest !== previous && matchesKeepAliveLeaseView(latest.view, view, payload)) {
        return latest.view;
      }
      return acceptLive(id, view);
    } finally {
      writes.delete(controller);
    }
  }

  function invalidateAll() {
    // An old account can still deliver a late write after cancellation.
    writeGenerations.clear();
    for (const controller of writes) controller.abort();
    for (const { controller } of reads.values()) controller.abort();
    reads.clear();
    if (listRead) {
      listRead.controller.abort();
      listRead = null;
    }
    views.clear();
  }

  return {
    peek,
    read,
    list,
    acceptLive,
    invalidateAll,
    setMode,
    isLoading: id => reads.has(id),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const { controller } of reads.values()) controller.abort();
      if (listRead) listRead.controller.abort();
      for (const controller of writes) controller.abort();
      reads.clear();
      listRead = null;
      writes.clear();
      writeGenerations.clear();
      views.clear();
    },
  };
}
