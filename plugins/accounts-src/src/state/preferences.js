const RELAY_PREFS_KEY = "relayPrefs";

export function createRelayPreferences(storage, onSaved) {
  const listeners = new Set();
  let prefs;
  let reading;
  let writing = Promise.resolve();
  let disposed = false;

  function getPrefs() {
    if (prefs) return Promise.resolve(prefs);
    reading ??= Promise.resolve().then(() => storage.get(RELAY_PREFS_KEY)).then(saved => {
      prefs = Object.freeze({
        enabled: saved?.enabled !== false,
        autoContinueAfterSwitch: saved?.autoContinueAfterSwitch !== false,
      });
      return prefs;
    }).finally(() => { reading = undefined; });
    return reading;
  }

  return {
    getPrefs,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    savePref(key, value) {
      if ((key !== "enabled" && key !== "autoContinueAfterSwitch") || typeof value !== "boolean") {
        return Promise.reject(new TypeError("撞限接力设置无效。"));
      }
      const operation = writing.then(async () => {
        const previous = await getPrefs();
        if (disposed) return previous;
        const next = Object.freeze({ ...previous, [key]: value });
        try {
          await storage.set(RELAY_PREFS_KEY, next);
        } catch (cause) {
          prefs = undefined;
          throw cause;
        }
        if (disposed) return next;
        prefs = next;
        for (const listener of listeners) listener(next);
        onSaved(key, value);
        return next;
      });
      writing = operation.catch(() => {});
      return operation;
    },
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
