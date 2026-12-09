const SIDEBAR_TIDY_SERVICE = Symbol.for("ekdp.sidebar-tidy.v1");

export function createSidebarTidy(onUnavailable) {
  let enabled = false;
  let release = null;
  let warned = false;

  return {
    sync(next) {
      const value = Boolean(next);
      if (value === enabled) return;
      enabled = value;
      release?.();
      release = null;
      const service = globalThis[SIDEBAR_TIDY_SERVICE];
      if (typeof service?.sync !== "function") {
        if (value && !warned) {
          warned = true;
          onUnavailable?.();
        }
        return;
      }
      release = service.sync("monitor", value);
    },
    dispose() {
      release?.();
      release = null;
      enabled = false;
    }
  };
}
