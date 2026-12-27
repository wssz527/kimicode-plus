import { CONFIG_KEYS, CONFIG_KEY_SET, DEFAULT_CONFIG, normalizeConfig } from "../model/css-plan.js";
import {
  DEFAULT_PREFERENCES,
  OFFICIAL_SKIN_ID,
  normalizePreferences,
  normalizeSkin,
  sanitizeSkinId,
} from "../model/skin-schema.js";
import { estimateUtf8Bytes } from "../utils/encoding.js";

export const SKIN_STATE_KEY = "skin.state";
export const SKIN_PACK_KEY_PREFIX = "skin.pack.";
export const MAX_CUSTOM_SKINS = 32;
export const MAX_SKIN_STORAGE_BYTES = 28 * 1024;

const KNOWN_KEY_PREFIXES = Object.freeze([
  "kimicode-plus.tweaks:",
  "kimicode-plus.tweaks.",
  "ekdp:kimicode-plus.tweaks:",
  "ekdp-tweaks:",
  "ekdp.tweaks.",
  "skin.",
]);

export function isRelevantStorageEvent(event) {
  if (!event || event.key == null) return true;
  if (typeof event.key !== "string") return false;
  const key = event.key.trim();
  if (!key) return true;
  if (CONFIG_KEY_SET.has(key)) return true;
  for (const prefix of KNOWN_KEY_PREFIXES) {
    if (key.startsWith(prefix)) return true;
  }
  return false;
}

export async function readConfigFromStorage(ctx, options = {}) {
  if (!ctx?.storage?.get) {
    return { config: { ...DEFAULT_CONFIG }, raw: {}, hadError: false, failedKeys: [] };
  }
  const raw = {};
  const failedKeys = [];
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== undefined) raw[key] = value;
      } catch {
        failedKeys.push(key);
      }
    }),
  );
  return { config: normalizeConfig(raw, options), raw, hadError: failedKeys.length > 0, failedKeys };
}

export async function writeConfigPatchToStorage(ctx, patch = {}) {
  if (!ctx?.storage?.set) return false;
  const normalized = normalizeConfig(patch);
  const entries = [];
  for (const key of Object.keys(patch)) {
    if (!CONFIG_KEY_SET.has(key)) continue;
    const val = key === "bodyFontScale" ? String(normalized[key]) : normalized[key];
    entries.push([key, val]);
  }
  if (entries.length === 0) return true;
  await Promise.all(entries.map(([key, val]) => ctx.storage.set(key, val)));
  return true;
}

export async function readSkinStateMetaOnly(ctx) {
  if (!ctx?.storage?.get) {
    return {
      activeSkinId: OFFICIAL_SKIN_ID,
      preferences: normalizePreferences(DEFAULT_PREFERENCES),
      customSkinIds: [],
      metaReadFailed: false,
      found: false,
    };
  }
  let activeSkinId = OFFICIAL_SKIN_ID;
  let preferences = normalizePreferences(DEFAULT_PREFERENCES);
  let indexItems = [];
  let metaReadFailed = false;
  let found = false;

  try {
    const rawState = await ctx.storage.get(SKIN_STATE_KEY);
    if (rawState !== undefined && rawState !== null) {
      found = true;
      if (typeof rawState === "object") {
        if (typeof rawState.activeSkinId === "string" && rawState.activeSkinId.trim()) {
          activeSkinId = sanitizeSkinId(rawState.activeSkinId, OFFICIAL_SKIN_ID);
        }
        if (rawState.preferences && typeof rawState.preferences === "object") {
          preferences = normalizePreferences(rawState.preferences);
        }
        if (Array.isArray(rawState.customSkinIds)) {
          indexItems = rawState.customSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean);
        }
      }
    }
  } catch {
    metaReadFailed = true;
  }

  return {
    activeSkinId,
    preferences,
    customSkinIds: [...new Set(indexItems)].slice(0, MAX_CUSTOM_SKINS),
    metaReadFailed,
    found,
  };
}

export async function readSkinStateFromStorage(ctx) {
  if (!ctx?.storage?.get) {
    return {
      activeSkinId: OFFICIAL_SKIN_ID,
      preferences: normalizePreferences(DEFAULT_PREFERENCES),
      customSkins: [],
      customSkinIds: [],
      hadError: false,
      metaReadFailed: false,
      failedPackIds: [],
      found: false,
    };
  }

  let activeSkinId = OFFICIAL_SKIN_ID;
  let preferences = normalizePreferences(DEFAULT_PREFERENCES);
  let indexItems = [];
  let metaReadFailed = false;
  let found = false;

  try {
    const rawState = await ctx.storage.get(SKIN_STATE_KEY);
    if (rawState !== undefined && rawState !== null) {
      found = true;
      if (typeof rawState === "object") {
        if (typeof rawState.activeSkinId === "string" && rawState.activeSkinId.trim()) {
          activeSkinId = sanitizeSkinId(rawState.activeSkinId, OFFICIAL_SKIN_ID);
        }
        if (rawState.preferences && typeof rawState.preferences === "object") {
          preferences = normalizePreferences(rawState.preferences);
        }
        if (Array.isArray(rawState.customSkinIds)) {
          indexItems = rawState.customSkinIds.map((id) => sanitizeSkinId(id, "")).filter(Boolean);
        }
      }
    }
  } catch {
    metaReadFailed = true;
  }

  const uniqueIds = [...new Set(indexItems)].slice(0, MAX_CUSTOM_SKINS);
  const customSkins = [];
  const failedPackIds = [];
  if (!metaReadFailed && uniqueIds.length > 0) {
    await Promise.all(
      uniqueIds.map(async (id) => {
        try {
          const rawPack = await ctx.storage.get(`${SKIN_PACK_KEY_PREFIX}${id}`);
          if (rawPack && typeof rawPack === "object") {
            customSkins.push(normalizeSkin({ ...rawPack, id, builtin: false, tier: "custom" }));
          }
        } catch {
          failedPackIds.push(id);
        }
      }),
    );
    const orderMap = new Map(uniqueIds.map((id, idx) => [id, idx]));
    customSkins.sort((a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999));
  }

  return {
    activeSkinId,
    preferences,
    customSkins,
    customSkinIds: uniqueIds,
    hadError: metaReadFailed || failedPackIds.length > 0,
    metaReadFailed,
    failedPackIds,
    found,
  };
}

export async function writeSkinStateMeta(ctx, { activeSkinId, preferences, customSkinIds }) {
  if (!ctx?.storage?.set) return false;
  const payload = {
    activeSkinId: sanitizeSkinId(activeSkinId, OFFICIAL_SKIN_ID),
    preferences: normalizePreferences(preferences || {}),
    customSkinIds: [...new Set((Array.isArray(customSkinIds) ? customSkinIds : []).map((id) => sanitizeSkinId(id, "")).filter(Boolean))].slice(0, MAX_CUSTOM_SKINS),
  };
  await ctx.storage.set(SKIN_STATE_KEY, payload);
  return true;
}

export async function saveCustomSkinToStorage(ctx, skin, metaState) {
  if (!ctx?.storage?.set) {
    throw new Error("当前运行环境缺少存储写入能力");
  }
  const normalized = normalizeSkin({
    ...skin,
    builtin: false,
    tier: "custom",
    updatedAt: new Date().toISOString(),
  });
  if (normalized.id === OFFICIAL_SKIN_ID) {
    throw new Error("不能覆盖官方原版皮肤");
  }
  if (estimateUtf8Bytes(normalized) > MAX_SKIN_STORAGE_BYTES) {
    throw new Error("皮肤配置超出单条存储上限（28 KiB），请精简高级 CSS 后重试");
  }

  const existingIds = Array.isArray(metaState?.customSkinIds) ? metaState.customSkinIds : [];
  const nextIds = [normalized.id, ...existingIds.filter((id) => id && id !== normalized.id)];
  if (nextIds.length > MAX_CUSTOM_SKINS) {
    throw new Error(`自建皮肤数量已达上限（最多 ${MAX_CUSTOM_SKINS} 套），请先删除旧皮肤`);
  }

  const key = `${SKIN_PACK_KEY_PREFIX}${normalized.id}`;
  const previous = await ctx.storage.get(key);
  if (existingIds.includes(normalized.id)) {
    const expected = metaState.expectedSkin;
    if (!previous || !expected || JSON.stringify(normalizeSkin({ ...previous, id: normalized.id, builtin: false, tier: "custom" })) !== JSON.stringify(normalizeSkin(expected))) {
      throw new Error("原皮肤已更新或暂时无法读取，请另存新皮肤");
    }
  } else if (previous != null) {
    throw new Error("已有同名标识的皮肤，请另存新皮肤");
  }
  await ctx.storage.set(key, normalized);
  try {
    await writeSkinStateMeta(ctx, {
      activeSkinId: metaState?.activate ? normalized.id : (metaState?.activeSkinId || OFFICIAL_SKIN_ID),
      preferences: metaState?.preferences,
      customSkinIds: nextIds,
    });
  } catch (error) {
    // The storage API has no multi-key transaction. Only compensate our own
    // write if the index still has the pre-save value and the pack is ours.
    try {
      const state = await readSkinStateMetaOnly(ctx);
      const current = await ctx.storage.get(key);
      if (state.metaReadFailed || state.activeSkinId !== metaState.activeSkinId ||
          JSON.stringify(state.customSkinIds) !== JSON.stringify(existingIds) ||
          !current || JSON.stringify(normalizeSkin(current)) !== JSON.stringify(normalized)) {
        throw new Error("storage changed");
      }
      if (previous != null) await ctx.storage.set(key, previous);
      else await ctx.storage.delete(key);
    } catch {
      throw new Error("无法确认保存结果，已保留草稿。请重新打开皮肤中心核对作品");
    }
    throw error;
  }
  return { skin: normalized, index: nextIds };
}

export async function deleteCustomSkinFromStorage(ctx, skinId, metaState) {
  const clean = sanitizeSkinId(skinId, "");
  const existingIds = Array.isArray(metaState?.customSkinIds) ? metaState.customSkinIds : [];
  if (!clean) return existingIds;
  const nextIds = existingIds.filter((id) => id !== clean);
  const nextActive = metaState?.activeSkinId === clean ? OFFICIAL_SKIN_ID : (metaState?.activeSkinId || OFFICIAL_SKIN_ID);
  const wrote = await writeSkinStateMeta(ctx, {
    activeSkinId: nextActive,
    preferences: metaState?.preferences,
    customSkinIds: nextIds,
  });
  if (!wrote) {
    throw new Error("当前运行环境缺少存储写入能力");
  }
  if (ctx?.storage?.delete) {
    await ctx.storage.delete(`${SKIN_PACK_KEY_PREFIX}${clean}`).catch(() => {});
  }
  return nextIds;
}
