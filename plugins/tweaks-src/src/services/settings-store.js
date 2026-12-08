import { CONFIG_KEYS, CONFIG_KEY_SET, DEFAULT_CONFIG, normalizeConfig } from "../model/css-plan.js";

const KNOWN_KEY_PREFIXES = Object.freeze([
  "kimicode-plus.tweaks:",
  "kimicode-plus.tweaks.",
  "ekdp:kimicode-plus.tweaks:",
  "ekdp-tweaks:",
  "ekdp.tweaks.",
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
    return {
      config: { ...DEFAULT_CONFIG },
      raw: {},
      hadError: false,
    };
  }
  const raw = {};
  let hadError = false;
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== undefined) raw[key] = value;
      } catch {
        hadError = true;
      }
    }),
  );
  return {
    config: normalizeConfig(raw, options),
    raw,
    hadError,
  };
}
