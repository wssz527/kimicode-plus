const HANDLED_MAX = 128;
const HANDLED_TTL_MS = 30 * 60_000;

export function createHandledEntries(now = Date.now) {
  const handled = new Map();
  return {
    add(key) {
      handled.delete(key);
      handled.set(key, now() + HANDLED_TTL_MS);
      if (handled.size > HANDLED_MAX) handled.delete(handled.keys().next().value);
    },
    has(key) {
      const expires = handled.get(key);
      if (expires > now()) return true;
      handled.delete(key);
      return false;
    },
    prune(previous, currentKeys) {
      for (const entry of previous) {
        if (!entry.hasEventId && !currentKeys.has(entry.key)) handled.delete(entry.key);
      }
      for (const [key, expires] of handled) {
        if (expires <= now()) handled.delete(key);
      }
    },
    clear: () => handled.clear(),
  };
}
