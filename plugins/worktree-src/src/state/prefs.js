import { isAbsolutePath, normalizePathKey } from "../model/path-key.js";

export const STORAGE_PREFS_KEY = "worktree.prefs.v1";
export const MAX_WATCHED_PATHS = 24;

export function createPreferences(ctx, state, isDisposed) {
  async function loadPreferences() {
    if (!ctx?.storage?.get) return;
    try {
      const saved = await ctx.storage.get(STORAGE_PREFS_KEY);
      if (isDisposed() || !saved || typeof saved !== "object") return;
      if (Array.isArray(saved.watchedPaths)) {
        const dedup = [];
        const seen = new Set();
        for (const raw of saved.watchedPaths) {
          if (typeof raw !== "string") continue;
          const clean = raw.trim();
          if (!isAbsolutePath(clean)) continue;
          const key = normalizePathKey(clean);
          if (seen.has(key)) continue;
          seen.add(key);
          dedup.push(clean);
          if (dedup.length >= MAX_WATCHED_PATHS) break;
        }
        state.watchedPaths = dedup;
      }
      if (typeof saved.autoRefresh === "boolean") {
        state.autoRefresh = saved.autoRefresh;
      }
      if (typeof saved.includeArchived === "boolean") {
        state.includeArchived = saved.includeArchived;
      }
    } catch {
      // Ignore storage read errors and fall back to defaults.
    }
  }

  async function persistPreferences() {
    if (!ctx?.storage?.set || isDisposed()) return;
    try {
      await ctx.storage.set(STORAGE_PREFS_KEY, {
        version: 1,
        watchedPaths: state.watchedPaths.slice(0, MAX_WATCHED_PATHS),
        autoRefresh: state.autoRefresh,
        includeArchived: state.includeArchived,
        updatedAt: Date.now(),
      });
    } catch {
      // Non-fatal; keep runtime state responsive.
    }
  }
  return { loadPreferences, persistPreferences };
}
