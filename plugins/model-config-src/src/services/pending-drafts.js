const PENDING_MODELS_KEY = Symbol.for("ekd.providerPendingModels");
export const NEW_PROVIDER_SCOPE = "__new__";

function getPendingStore(create = false) {
  let store = globalThis[PENDING_MODELS_KEY];
  if (store instanceof Map) return store;
  if (!create) return null;
  store = new Map();
  globalThis[PENDING_MODELS_KEY] = store;
  return store;
}

export function pendingScopeFor(providerId) {
  const id = String(providerId ?? "").trim();
  return id || NEW_PROVIDER_SCOPE;
}

export function setPendingModel(scope, modelId, edit) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId || !edit || typeof edit !== "object") return;
  const store = getPendingStore(true);
  let bucket = store.get(cleanScope);
  if (!(bucket instanceof Map)) {
    bucket = new Map();
    store.set(cleanScope, bucket);
  }
  bucket.set(cleanId, { ...edit });
}

export function getPendingModel(scope, modelId) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId) return null;
  const store = getPendingStore(false);
  return store?.get(cleanScope)?.get(cleanId) ?? null;
}

export function deletePendingModel(scope, modelId) {
  const cleanScope = pendingScopeFor(scope);
  const cleanId = String(modelId ?? "").trim();
  if (!cleanId) return;
  const store = getPendingStore(false);
  const bucket = store?.get(cleanScope);
  if (bucket instanceof Map) {
    bucket.delete(cleanId);
    if (bucket.size === 0) store.delete(cleanScope);
  }
}

export function renamePendingModel(scope, oldId, newId) {
  const cleanScope = pendingScopeFor(scope);
  const from = String(oldId ?? "").trim();
  const to = String(newId ?? "").trim();
  if (!from || !to || from === to) return;
  const existing = getPendingModel(cleanScope, from);
  if (!existing) return;
  deletePendingModel(cleanScope, from);
  setPendingModel(cleanScope, to, existing);
}

export function clearPendingScope(scope) {
  const cleanScope = pendingScopeFor(scope);
  const store = getPendingStore(false);
  store?.delete(cleanScope);
}
