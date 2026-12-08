export const SYNC_EVENT = "ekdp-mc:models-updated";
export const FOCUS_EVENT = "ekdp-mc:focus-editor";
const events = [SYNC_EVENT, "ekd:config-saved", "ekd:official-config-changed"];
const windows = globalThis[Symbol.for("kimicode-plus.model-config.sync.v1")] ??= new WeakMap();

function createSync(win, store) {
  let queued;
  let refs = 0;
  const seen = new Set();
  function queue() {
    queued ??= Promise.resolve().then(() => {
      queued = null;
      return refs > 0 ? store.refresh({ force: true }) : false;
    });
    return queued;
  }
  function receive(event) {
    const id = event.detail?.changeId;
    if (id != null) {
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > 128) seen.delete(seen.values().next().value);
    }
    void queue();
  }
  return {
    retain() {
      if (++refs === 1) for (const event of events) win.addEventListener?.(event, receive);
      return () => {
        if (--refs === 0) {
          for (const event of events) win.removeEventListener?.(event, receive);
          seen.clear();
        }
      };
    },
    saved() {
      const detail = { source: "kimicode-plus.model-config", changeId: Symbol(SYNC_EVENT) };
      const EventCtor = win.CustomEvent ?? globalThis.CustomEvent;
      if (typeof EventCtor === "function") {
        for (const event of events.slice(0, 2)) win.dispatchEvent?.(new EventCtor(event, { detail }));
      }
      return queue();
    },
  };
}

export function connectSync(win, store) {
  if (!win) return { release() {}, saved: () => store.refresh({ force: true }) };
  let stores = windows.get(win);
  if (!stores) {
    stores = new WeakMap();
    windows.set(win, stores);
  }
  let sync = stores.get(store);
  if (!sync) {
    sync = createSync(win, store);
    stores.set(store, sync);
  }
  return { release: sync.retain(), saved: sync.saved };
}
