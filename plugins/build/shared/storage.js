export function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
}

export function isUnsupportedCas(error) {
  const code = error?.code;
  const status = Number(error?.status || error?.statusCode);
  return code === "PLUGIN_STORAGE_UNAVAILABLE"
    || code === "PLUGIN_ACTION_UNKNOWN"
    || status === 404
    || status === 501;
}

export async function updateStoredValue(storage, key, update, { fallback, attempts = 8 } = {}) {
  if (!storage?.set) throw new Error("存储不可用");
  if (typeof storage.compareAndSet !== "function") {
    const current = fallback === undefined ? await storage.get(key) : fallback;
    const next = await update(current, 0);
    await storage.set(key, next);
    return next;
  }
  let expected = await storage.get(key);
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const next = await update(expected, attempt);
    try {
      const result = await storage.compareAndSet(key, expected, next);
      if (result?.swapped) return next;
      if (result?.found === false) expected = undefined;
      else if (Object.hasOwn(result ?? {}, "current")) expected = result.current;
      else expected = await storage.get(key);
    } catch (error) {
      if (!isUnsupportedCas(error)) throw error;
      await storage.set(key, next);
      return next;
    }
  }
  throw new Error("多个窗口正在同时更新，请稍后重试");
}
