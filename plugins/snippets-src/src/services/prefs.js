const KEY = "snippets_prefs_v1";

function mergePrefs(base, next) {
  return {
    exportRedactPaths: typeof next?.exportRedactPaths === "boolean" ? next.exportRedactPaths : base.exportRedactPaths,
    exportCardScheme: next?.exportCardScheme === "light" || next?.exportCardScheme === "dark" ? next.exportCardScheme : base.exportCardScheme,
  };
}

export function createPrefs(storage) {
  let committed = { exportRedactPaths: true, exportCardScheme: "dark" };
  return {
    async read() {
      committed = mergePrefs(committed, await storage?.get?.(KEY));
      return committed;
    },
    async persist(patch) {
      const next = mergePrefs(committed, patch);
      await storage?.set?.(KEY, next);
      committed = next;
      return committed;
    },
    current: () => committed,
  };
}
