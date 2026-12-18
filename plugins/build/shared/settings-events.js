export function watchPluginSettings(pluginId, onSaved) {
  const observers = new Set();
  const active = new WeakSet();
  const channel = typeof window !== "undefined" && typeof window.BroadcastChannel === "function"
    ? new window.BroadcastChannel(`ekdp-settings:${pluginId}`) : null;
  const receive = event => {
    if (!event?.detail?.pluginId || event.detail.pluginId === pluginId) onSaved();
  };
  const watchSave = event => {
    if (typeof MutationObserver !== "function") return;
    const path = event.composedPath?.() || [];
    const container = path.find(node => node?.dataset?.ekdpPlugin === pluginId);
    const form = path.find(node => node?.hasAttribute?.("data-ekdp-schema-form"));
    if (!container || !form || active.has(form)) return;
    if (event.type === "click" && !path.some(node => node?.matches?.('button[type="submit"]'))) return;
    const status = form.querySelector(".ekdp-kit-schema-status");
    if (!status) return;
    active.add(form);
    const stop = () => {
      clearTimeout(timeout);
      observer.disconnect();
      active.delete(form);
      observers.delete(stop);
    };
    const observer = new MutationObserver(() => {
      if (status.classList.contains("is-error")) stop();
      if (!status.classList.contains("is-success")) return;
      stop();
      onSaved();
      channel?.postMessage("saved");
    });
    const timeout = setTimeout(stop, 15_000);
    observers.add(stop);
    observer.observe(status, { attributes: true, subtree: true, childList: true, characterData: true });
  };
  channel?.addEventListener("message", onSaved);
  for (const name of ["storage", "ekd:plugin-settings-changed"]) globalThis.addEventListener?.(name, receive);
  for (const name of ["click", "submit"]) globalThis.addEventListener?.(name, watchSave, true);
  return () => {
    for (const stop of observers) stop();
    channel?.close();
    for (const name of ["storage", "ekd:plugin-settings-changed"]) globalThis.removeEventListener?.(name, receive);
    for (const name of ["click", "submit"]) globalThis.removeEventListener?.(name, watchSave, true);
  };
}
