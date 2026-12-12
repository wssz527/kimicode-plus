import type { Bridge } from "./bridge.js";
import { PluginError, type Disposable, type PlannerThread } from "./context.js";
import type { Scope } from "./scope.js";

interface Subscriber {
  scope: string;
  listener(payload: unknown): void;
  dispose(): void;
}

interface Group<Origin> {
  id: string;
  token: string;
  allowsScope(scope: string): boolean;
  bridge: Bridge;
  origin: Origin;
  subscriptions: Set<Subscriber>;
  cursor: Map<string, number>;
  bootId?: string;
  scopeOffset?: number;
  failures: number;
  retryAt: number;
  job?: PollJob<Origin>;
}

interface PollJob<Origin> {
  leader: Group<Origin>;
  members: Group<Origin>[];
  controller: AbortController;
}

interface PollPage {
  events: Array<{ sequence: number; scope: string; value: unknown }>;
  next: number;
  reset?: boolean;
  bootId?: string;
  peerScopes?: Array<string[] | null>;
}

function attachEventEnvelope(value: unknown, sequence?: number, bootId?: string): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const payload = { ...value } as Record<string, unknown>;
  if (sequence !== undefined && sequence !== null && !("_seq" in payload)) {
    payload._seq = sequence;
    if (payload.seq == null) payload.seq = sequence;
  }
  if (bootId && !("_bootId" in payload)) payload._bootId = bootId;
  return payload;
}

export function createEventPump<Origin>(
  reportFailure: (id: string, error: unknown, code: string, message: string, origin: Origin) => void,
  invalidate: (scope: string) => void,
  invalidateAll: () => void,
) {
  const groups = new Map<string, Group<Origin>>();
  const jobs = new Set<PollJob<Origin>>();
  let stopped = false;
  let batchUnsupported = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queued = false;

  function schedule() {
    if (queued || stopped) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      dispatch();
    });
  }

  function live(group: Group<Origin>) {
    return !stopped && groups.get(group.id) === group && group.subscriptions.size > 0;
  }

  function scopesFor(group: Group<Origin>): string[] {
    return [...new Set([...group.subscriptions].map(subscription => subscription.scope))];
  }

  function detach(job: PollJob<Origin>) {
    if (!jobs.delete(job)) return;
    for (const group of job.members) if (group.job === job) group.job = undefined;
  }

  function interrupt(job: PollJob<Origin> | undefined) {
    if (!job) return;
    detach(job);
    job.controller.abort();
  }

  function fail(group: Group<Origin>, error: unknown) {
    if (!live(group)) return;
    group.failures++;
    group.retryAt = Date.now() + (group.failures > 3 ? 15000 : 1000);
    if (group.failures === 1) reportFailure(group.id, error, "PLUGIN_EVENT_POLL_FAILED", "事件轮询失败", group.origin);
  }

  function deliver(group: Group<Origin>, scope: string, value: unknown, sequence?: number, bootId?: string) {
    for (const sub of [...group.subscriptions]) {
      if (sub.scope !== scope || !live(group) || !group.subscriptions.has(sub)) continue;
      const failed = (error: unknown) => {
        if (!live(group) || !group.subscriptions.has(sub)) return;
        sub.dispose();
        reportFailure(group.id, error, "PLUGIN_EVENT_FAILED", `处理 ${scope} 事件失败`, group.origin);
      };
      try {
        const result: unknown = sub.listener(attachEventEnvelope(structuredClone(value), sequence, bootId));
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          void Promise.resolve(result).catch(failed);
        }
      } catch (error) {
        failed(error);
      }
    }
  }

  function restore(group: Group<Origin>, scopes: string[], bootId?: string) {
    for (const scope of scopes) {
      if (!scope.startsWith("planner:")) continue;
      void group.bridge.call<PlannerThread>("planner.get", { id: scope.slice("planner:".length) }).then(snapshot => {
        if (live(group)) deliver(group, scope, snapshot, undefined, bootId);
      }).catch(error => {
        if (live(group)) reportFailure(group.id, error, "PLUGIN_EVENT_RESET_FAILED", `恢复 ${scope} 状态失败`, group.origin);
      });
    }
  }

  async function poll(job: PollJob<Origin>, wanted: string[]) {
    const { leader, members, controller } = job;
    const peers = members.slice(1);
    const interests = members.map(group => scopesFor(group));
    const rotate = wanted.length > 32;
    if (rotate) {
      // Oversized subscribers poll alone. Advance only the cursors in this page.
      const start = (leader.scopeOffset ?? 0) % wanted.length;
      leader.scopeOffset = start + 32 >= wanted.length ? 0 : start + 32;
      wanted = wanted.slice(start, start + 32);
      interests[0] = wanted;
    }
    const after = Math.min(...members.flatMap((group, index) => interests[index]!.map(scope => group.cursor.get(scope) ?? 0)));
    const started = Date.now();
    const waitMs = rotate ? 1000 : 10000;
    const deadline = setTimeout(() => {
      if (!jobs.has(job)) return;
      fail(leader, new PluginError(503, "PLUGIN_EVENTS_UNAVAILABLE", "事件通道暂不可用"));
      interrupt(job);
      schedule();
    }, waitMs + 1000);
    controller.signal.addEventListener("abort", () => clearTimeout(deadline), { once: true });
    (deadline as unknown as { unref?: () => void } | undefined)?.unref?.();
    try {
      const page = await leader.bridge.call<PollPage>("events.poll", {
        after, scopes: wanted, waitMs,
        ...(peers.length ? { peerTokens: peers.map(peer => peer.token) } : {}),
      }, { signal: controller.signal });
      if (!jobs.has(job)) return;
      if (peers.length && (!Array.isArray(page.peerScopes) || page.peerScopes.length !== peers.length)) {
        batchUnsupported = true;
      }
      if (page.reset || (page.bootId && members.some(group => group.bootId && group.bootId !== page.bootId))) {
        invalidateAll();
      }
      for (const scope of new Set(page.events.map(event => event.scope))) invalidate(scope);
      // Batch bursts of counters while leaving ordinary session events on the normal cadence.
      const activityOnly = peers.length > 0 && page.events.length > 0 && page.events.every(event => event.scope === "activity");
      const finished = Date.now();
      const delay = activityOnly ? 250 : finished - started < 50 ? (page.events.length ? 20 : 50) : 0;
      const nextRetryAt = finished + delay;
      for (const [index, group] of members.entries()) {
        if (!live(group)) continue;
        const granted = index ? page.peerScopes?.[index - 1] : wanted;
        if (index && batchUnsupported) continue;
        if (!Array.isArray(granted) || (index && !interests[index]!.every(scope => granted.includes(scope)))) {
          fail(group, new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有事件订阅权限"));
          continue;
        }
        const subscribed = interests[index]!.filter(scope => granted.includes(scope));
        const oldBoot = group.bootId;
        if (page.bootId) group.bootId = page.bootId;
        group.failures = 0;
        group.retryAt = nextRetryAt;
        if (page.bootId && oldBoot && oldBoot !== page.bootId) {
          group.cursor.clear();
          group.retryAt = 0;
          restore(group, subscribed, page.bootId);
          continue;
        }
        for (const event of page.events) {
          if (!subscribed.includes(event.scope)) continue;
          // When replaying a peer's backlog, the leader already saw older events.
          if (after < (group.cursor.get(event.scope) ?? 0) && event.sequence <= group.cursor.get(event.scope)!) continue;
          deliver(group, event.scope, event.value, event.sequence, page.bootId);
        }
        if (Number.isFinite(page.next)) for (const scope of subscribed) group.cursor.set(scope, page.next);
        if (page.reset) restore(group, subscribed);
      }
    } catch (error) {
      if (jobs.has(job)) fail(leader, error);
    } finally {
      if (deadline !== undefined) clearTimeout(deadline);
      detach(job);
      schedule();
    }
  }

  function dispatch() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (stopped) return;
    const now = Date.now();
    const available = [...groups.values()].filter(group => live(group) && !group.job);
    const ready = available.filter(group => group.retryAt <= now).map(group => ({ group, wanted: scopesFor(group) }));
    const canShare = (leader: Group<Origin>, wanted: string[]) =>
      !wanted.some(scope => scope.startsWith("planner:")) && wanted.every(leader.allowsScope);
    const coverage = (group: Group<Origin>) => ready.filter(peer => canShare(group, peer.wanted)).length;
    const ranked = ready.map(candidate => ({ ...candidate, coverage: coverage(candidate.group) }));
    ranked.sort((a, b) => b.coverage - a.coverage || b.wanted.length - a.wanted.length);
    for (const { group, wanted } of ranked) {
      if (group.job) continue;
      const scopes = new Set(wanted);
      const members = [group];
      if (!batchUnsupported && wanted.length <= 32 && canShare(group, wanted)) {
        for (const peer of ready) {
          if (peer.group.job || peer.group === group || !canShare(group, peer.wanted)) continue;
          if (scopes.size + peer.wanted.filter(scope => !scopes.has(scope)).length > 32) continue;
          members.push(peer.group);
          for (const scope of peer.wanted) scopes.add(scope);
          if (members.length === 33) break;
        }
      }
      const job: PollJob<Origin> = { leader: group, members, controller: new AbortController() };
      for (const member of members) member.job = job;
      jobs.add(job);
      void poll(job, [...scopes]);
    }
    const retryAt = Math.min(...available.filter(group => !group.job).map(group => group.retryAt));
    if (Number.isFinite(retryAt)) {
      timer = setTimeout(dispatch, Math.max(0, retryAt - Date.now()));
      (timer as unknown as { unref?: () => void }).unref?.();
    }
  }

  function release(id: string) {
    const group = groups.get(id);
    if (!group) return;
    groups.delete(id);
    if (group.job?.leader === group) interrupt(group.job);
    schedule();
  }

  return {
    subscribe(id: string, token: string, bridge: Bridge, scope: string, listener: (payload: unknown) => void, owner: Scope, origin: Origin, allowsScope: (scope: string) => boolean): Disposable {
      let group = groups.get(id);
      if (!group || group.origin !== origin) {
        release(id);
        group = { id, token, bridge, origin, allowsScope, subscriptions: new Set(), cursor: new Map(), failures: 0, retryAt: 0 };
        groups.set(id, group);
      }
      const current = group;
      const dispose = () => {
        owner.remove(dispose);
        if (!current.subscriptions.delete(subscription) || groups.get(id) !== current) return;
        if (current.subscriptions.size === 0) release(id);
        else if (!scopesFor(current).includes(scope)) {
          current.cursor.delete(scope);
          if (current.job?.leader === current) interrupt(current.job);
          schedule();
        }
      };
      const subscription = { scope, listener, dispose };
      const newScope = !scopesFor(current).includes(scope);
      current.subscriptions.add(subscription);
      if (newScope && current.job) interrupt(current.job);
      if (!current.failures) current.retryAt = 0;
      if (!batchUnsupported && !current.job) {
        const interests = scopesFor(current);
        for (const job of jobs) {
          if (job.members.length >= 33) continue;
          const wanted = scopesFor(job.leader);
          if (!wanted.some(name => name.startsWith("planner:")) && !interests.some(name => name.startsWith("planner:"))
              && (interests.every(job.leader.allowsScope) || wanted.every(current.allowsScope))) {
            interrupt(job);
            break;
          }
        }
      }
      schedule();
      owner.add(dispose);
      return { dispose };
    },
    release,
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      for (const job of jobs) interrupt(job);
      groups.clear();
    },
    get loopCount() {
      return jobs.size + [...groups.values()].filter(group => !group.job && live(group)).length;
    },
  };
}
