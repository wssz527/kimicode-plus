import { extractModelItems, normalizeModelItem } from "../model/models.js";

export function buildModelIndex(rawItems, knownOutputs, onModel) {
  const models = [];
  const byKey = new Map();
  const byProvider = new Map();
  const providersById = new Map();
  const exactRawKeys = new Set();
  for (const raw of rawItems) {
    const model = normalizeModelItem(raw, knownOutputs);
    if (!model.qualifiedKey) continue;
    const { provider, modelId, qualifiedKey } = model;
    if (byKey.has(qualifiedKey)) continue;
    onModel?.(raw, model);
    models.push(model);
    byKey.set(qualifiedKey, model);
    if (!provider) continue;
    if (!byProvider.has(provider)) byProvider.set(provider, new Map());
    byProvider.get(provider).set(modelId, model);
    if (!providersById.has(modelId)) providersById.set(modelId, new Set());
    providersById.get(modelId).add(provider);
    if (raw?.id === qualifiedKey || raw?.model === modelId || raw?.model === qualifiedKey) {
      exactRawKeys.add(qualifiedKey);
    }
  }
  return { models, byKey, byProvider, providersById, exactRawKeys };
}

export function createProviders(core) {
  return {
    async list(signal) {
      return extractModelItems(await core.request("models.list", undefined, { signal }));
    },
    save(providerId, entries, batch) {
      if (batch) return core.request("providers.updateModels", { providerId, models: entries });
      return core.request("providers.updateModel", { providerId, ...entries[0] });
    },
  };
}

export function readSavedModels(result, provider, entries) {
  const requested = new Set(entries.map(item => item.model));
  const readbacks = Array.isArray(result?.models)
    ? result.models
    : result?.model ? [{ key: result.key, model: result.model }] : [];
  const out = new Map();
  for (const entry of readbacks) {
    if (!entry?.model || typeof entry.model !== "object") continue;
    let key = String(entry.key || "");
    if (!requested.has(key) && requested.has(`${provider}/${key}`)) key = `${provider}/${key}`;
    if (!requested.has(key) && requested.size === 1 && !key) [key] = requested;
    if (!requested.has(key)) continue;
    out.set(key, { ...entry.model, id: key, provider, model: key.slice(provider.length + 1) });
  }
  return out;
}
