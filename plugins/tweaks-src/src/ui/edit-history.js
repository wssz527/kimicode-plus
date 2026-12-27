export const DEFAULT_HISTORY_LIMIT = 50;
export const DEFAULT_MERGE_WINDOW_MS = 800;

function defaultClone(value) {
  if (typeof globalThis.structuredClone === "function") return globalThis.structuredClone(value);
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

export function createEditHistory({
  limit = DEFAULT_HISTORY_LIMIT,
  mergeWindowMs = DEFAULT_MERGE_WINDOW_MS,
  clone = defaultClone,
  now = () => Date.now(),
} = {}) {
  const maxSteps = Math.max(1, Math.floor(Number(limit) || DEFAULT_HISTORY_LIMIT));
  const windowMs = Math.max(0, Number(mergeWindowMs) || 0);
  let entries = [];
  let index = -1;
  let lastMergeKey = null;
  let lastMergeTime = 0;

  function seal() {
    lastMergeKey = null;
    lastMergeTime = 0;
  }

  function reset(initialState) {
    entries = [clone(initialState)];
    index = 0;
    seal();
  }

  function clear() {
    entries = [];
    index = -1;
    seal();
  }

  function push(nextState, { mergeKey = null } = {}) {
    if (entries.length === 0) {
      reset(nextState);
      return;
    }
    const ts = now();
    const key = typeof mergeKey === "string" && mergeKey ? mergeKey : null;
    const canMerge = Boolean(
      key
      && key === lastMergeKey
      && index > 0
      && index === entries.length - 1
      && (ts - lastMergeTime) <= windowMs,
    );
    if (canMerge) {
      entries[index] = clone(nextState);
      lastMergeTime = ts;
      return;
    }
    if (index < entries.length - 1) {
      entries.length = index + 1;
    }
    entries.push(clone(nextState));
    index = entries.length - 1;
    while (entries.length > maxSteps + 1) {
      entries.shift();
      index -= 1;
    }
    lastMergeKey = key;
    lastMergeTime = key ? ts : 0;
  }

  function undo() {
    if (index <= 0) return null;
    index -= 1;
    seal();
    return clone(entries[index]);
  }

  function redo() {
    if (index < 0 || index >= entries.length - 1) return null;
    index += 1;
    seal();
    return clone(entries[index]);
  }

  return {
    reset,
    clear,
    push,
    seal,
    undo,
    redo,
    canUndo: () => index > 0,
    canRedo: () => index >= 0 && index < entries.length - 1,
    current: () => (index >= 0 ? clone(entries[index]) : null),
    // Avoid walking the whole stack on every slider event.
    snapshots: () => entries.map((entry) => clone(entry)),
    size: () => entries.length,
  };
}
