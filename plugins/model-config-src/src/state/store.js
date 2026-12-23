import { normalizeModelItem, readOptionalPositiveInt } from "../model/models.js";
import { buildModelIndex, createProviders, readSavedModels } from "../services/providers.js";

export const OUTPUT_CACHE_LIMIT = 256;
const runtimes = globalThis[Symbol.for("kimicode-plus.model-config.stores.v1")] ??= new WeakMap();

export function getModelStore(core) {
  let store = runtimes.get(core);
  if (!store) {
    store = createStore(core);
    runtimes.set(core, store);
  }
  return store;
}

export function createStore(core) {
  const providers = createProviders(core);
  const listeners = new Set();
  const busy = new Set();
  const knownOutputs = new Map();
  const receipts = new Map();
  let generation = 0;
  let snapshot = { ...buildModelIndex([]), generation, loaded: false, error: null };
  let pending = null;
  let controller;
  let readTimeout;

  function remember(cache, key, value) {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > OUTPUT_CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }

  function publish(change) {
    for (const listener of listeners) listener(change);
  }

  function cancelRefresh() {
    generation += 1;
    clearTimeout(readTimeout);
    controller?.abort();
    controller = null;
    pending = null;
  }

  function refresh({ force = false } = {}) {
    if (pending && !force) return pending;
    cancelRefresh();
    const sequence = generation;
    const requestController = new AbortController();
    controller = requestController;
    const timeout = readTimeout = setTimeout(() => requestController.abort(), 12_000);
    const task = providers.list(requestController.signal).then(raw => {
      if (sequence !== generation || requestController.signal.aborted) return false;
      const index = buildModelIndex(raw, knownOutputs, (item, model) => {
        const output = readOptionalPositiveInt(item, "max_output_size", "maxOutputSize");
        if (output !== undefined) remember(knownOutputs, model.qualifiedKey, output);
      });
      // A completed list read supersedes receipts for exact keys. Older
      // slash-key hosts still need the fallback for keys they cannot list.
      for (const key of receipts.keys()) {
        if (index.byKey.has(key)) receipts.delete(key);
      }
      snapshot = { ...index, generation: sequence, loaded: true, error: null };
      publish({ type: "snapshot" });
      return true;
    }, error => {
      if (sequence !== generation) return false;
      snapshot = { ...snapshot, generation: sequence, error };
      publish({ type: "snapshot" });
      return false;
    }).finally(() => {
      clearTimeout(timeout);
      if (pending === task) {
        pending = null;
        controller = null;
      }
    });
    pending = task;
    return task;
  }

  return {
    get snapshot() { return snapshot; },
    knownOutputs,
    receipts,
    refresh,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) cancelRefresh();
      };
    },
    isBusy(keys) { return keys.some(key => busy.has(key)); },
    lock(keys) {
      if (!keys.length || keys.some(key => busy.has(key))) return null;
      for (const key of keys) busy.add(key);
      publish({ type: "busy", keys });
      return () => {
        for (const key of keys) busy.delete(key);
        publish({ type: "busy", keys });
      };
    },
    async save(providerId, entries, batch = false) {
      const result = await providers.save(providerId, entries, batch);
      cancelRefresh();
      const records = new Map();
      const edits = new Map(entries.map(item => [item.model, item.edit]));
      for (const [key, raw] of readSavedModels(result, providerId, entries)) {
        const explicit = readOptionalPositiveInt(raw, "max_output_size", "maxOutputSize");
        const requested = edits.get(key);
        if (explicit !== undefined) remember(knownOutputs, key, explicit);
        else if (requested && Object.hasOwn(requested, "max_output_size")) {
          remember(knownOutputs, key, requested.max_output_size);
        }
        const record = normalizeModelItem(raw, knownOutputs);
        remember(receipts, key, record);
        records.set(key, record);
      }
      return records;
    },
  };
}
