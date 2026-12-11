import { PluginError } from "./context.js";

const sharedActions = new Set([
  "sessions.list", "sessions.view", "sessions.history", "sessions.prompts", "models.list", "recovery.get",
  "tools.list", "mcp.servers", "cache.summary", "cache.sessions", "cache.history", "cache.turns", "quota.balances",
  "cache.retention", "tasks.list", "agents.pool.get", "agents.rules.get", "accounts.list", "automation.get",
  "keepalive.session.get", "keepalive.list", "config.get", "workspace.worktrees", "workspace.conflicts", "schedule.status",
  "schedule.list",
]);

const scopes: Record<string, readonly string[]> = {
  activity: ["sessions", "tasks", "workspace"],
  cache: ["cache", "quota"],
  recovery: ["recovery", "automation"],
  automation: ["automation", "keepalive", "recovery"],
  config: ["config", "agents", "models", "tools", "mcp"],
  accounts: ["accounts", "cache", "quota", "keepalive", "recovery"],
  schedule: ["schedule"],
};

const writes: Record<string, readonly string[]> = {
  sessions: ["sessions.send", "sessions.create", "sessions.continue", "sessions.abort", "sessions.approve", "sessions.compact", "attachments.send", "handoff.commit", "tasks.stop"],
  recovery: ["recovery.check", "recovery.watch", "recovery.unwatch"],
  automation: ["automation.set", "keepalive.session.set"],
  config: ["config.save", "agents.pool.set", "agents.rules.set", "providers.updateModel", "providers.updateModels"],
  accounts: ["accounts.refreshQuotas", "accounts.switch", "accounts.cancelPending", "accounts.saveCurrent", "accounts.beginAdd", "accounts.completeAdd", "accounts.rename", "accounts.delete"],
  schedule: ["schedule.save", "schedule.delete", "schedule.toggle", "schedule.runNow", "schedule.markRead", "schedule.markAllRead", "schedule.archiveRun", "schedule.prefs"],
};
const writeScopes = new Map(Object.entries(writes).flatMap(([scope, actions]) => actions.map(action => [action, scope] as const)));
const extraWriteInvalidations: Record<string, readonly string[]> = {
  "sessions.compact": ["keepalive", "cache"],
  "accounts.switch": ["cache", "keepalive", "recovery"],
};
const readTTL = 1500;
const privilegedReads = new Set([
  "sessions.history", "models.list", "accounts.list", "workspace.worktrees", "workspace.conflicts",
  "schedule.status", "schedule.list",
]);

interface ReadEntry {
  family: string;
  owner: object;
  pending: Promise<unknown>;
  controller: AbortController;
  expireAt: number;
  waiters: number;
}

function aborted(): PluginError {
  return new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
}

function waitForRead(read: Promise<unknown>, signal?: AbortSignal): Promise<unknown> {
  if (!signal) return read;
  return new Promise((resolve, reject) => {
    const cancel = () => reject(aborted());
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
    void read.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancel));
  });
}

export function createSharedReads() {
  const entries = new Map<string, ReadEntry>();

  function invalidate(scope: string) {
    const families = scope === "sessions" || scope.startsWith("session:") ? scopes.activity
      : scope === "keepalive" ? scopes.automation : scopes[scope];
    if (!Array.isArray(families)) return;
    for (const [key, entry] of entries) if (families.includes(entry.family)) entries.delete(key);
  }

  return {
    invalidate,
    clear: () => entries.clear(),
    forPlugin(isLive: () => boolean) {
      const owner = {};
      const verifiedUntil = new Map<string, number>();
      return async (
        action: string,
        params: unknown,
        signal: AbortSignal | undefined,
        send: (params: unknown, signal?: AbortSignal) => Promise<unknown>,
      ): Promise<unknown> => {
        const writeScope = writeScopes.get(action);
        if (writeScope) {
          const extraScopes = extraWriteInvalidations[action];
          const clearScopes = () => {
            invalidate(writeScope);
            if (extraScopes) {
              for (const extraScope of extraScopes) invalidate(extraScope);
            }
          };
          clearScopes();
          try { return await send(params, signal); }
          finally { clearScopes(); }
        }
        if (!sharedActions.has(action)) return send(params, signal);
        if (!isLive()) throw new PluginError(409, "PLUGIN_DISABLED", "插件未启用");
        let canonical: string;
        let input: unknown;
        try {
          input = JSON.parse(JSON.stringify(params ?? {}));
          canonical = JSON.stringify(input, (_, value: unknown) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return value;
            const record = value as Record<string, unknown>;
            return Object.fromEntries(Object.keys(record).sort().map(key => [key, record[key]]));
          });
        } catch { return send(params, signal); }
        const now = Date.now();
        const key = `${action}:${canonical}`;
        let entry = entries.get(key);
        if (entry && entry.expireAt <= now) {
          entries.delete(key);
          entry = undefined;
        }
        // The core rechecks install integrity for privileged capabilities. A plugin
        // must pass that check itself before it can use another caller's result.
        const privileged = privilegedReads.has(action);
        if (privileged && entry && entry.owner !== owner && (verifiedUntil.get(action) ?? 0) <= now) {
          const value = await send(params, signal);
          if (!isLive()) throw new PluginError(409, "PLUGIN_DISABLED", "插件未启用");
          verifiedUntil.set(action, Date.now() + readTTL);
          return structuredClone(value);
        }
        if (!entry) {
          for (const [staleKey, stale] of entries) if (stale.expireAt <= now) entries.delete(staleKey);
          const controller = new AbortController();
          const pending = send(input, controller.signal).then(value => {
            if (privileged && !controller.signal.aborted) verifiedUntil.set(action, Date.now() + readTTL);
            return value;
          });
          entry = retain(action, key, owner, controller, pending);
        }
        const current = entry;
        current.waiters++;
        try {
          const value = await waitForRead(current.pending, signal);
          if (signal?.aborted) throw aborted();
          if (!isLive()) throw new PluginError(409, "PLUGIN_DISABLED", "插件未启用");
          return structuredClone(value);
        } catch (error) {
          if (current.owner !== owner && !signal?.aborted && isLive()) return structuredClone(await send(params, signal));
          throw error;
        } finally {
          if (--current.waiters === 0 && current.expireAt === Infinity) {
            if (entries.get(key) === current) entries.delete(key);
            current.controller.abort();
          }
        }
      };
    },
  };

  function retain(action: string, key: string, owner: object, controller: AbortController, pending: Promise<unknown>): ReadEntry {
    const entry: ReadEntry = {
      family: action.slice(0, action.indexOf(".")), owner, controller, pending, expireAt: Infinity, waiters: 0,
    };
    entry.pending = pending.then(value => {
      entry.expireAt = Date.now() + readTTL;
      return value;
    }, error => {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    });
    if (entries.size >= 128) entries.delete(entries.keys().next().value!);
    entries.set(key, entry);
    return entry;
  }
}
