const listeners = new Set();
const localEvents = new WeakSet();
const moduleOriginId = `ac-${globalThis.crypto?.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`}`;
const channelName = "kimicode-plus.config-refresh";
const hostChange = "ekd:official-config-changed";
const pluginChange = "ekdp-ac:state-changed";

export function notifyChange(scope, sourceId) {
  for (const listener of listeners) listener(scope, sourceId);
  if (typeof window === "undefined") return;
  if (typeof window.CustomEvent === "function") {
    const event = new window.CustomEvent(pluginChange, { detail: { scope, sourceId } });
    localEvents.add(event);
    window.dispatchEvent(event);
  }
  if (typeof window.BroadcastChannel !== "function") return;
  const channel = new window.BroadcastChannel(channelName);
  channel.postMessage({ scope, sourceId, originId: moduleOriginId });
  channel.close();
}

export function subscribeToChanges(scope, sourceId, callback) {
  const notify = (changedScope, source) => {
    if (source !== sourceId && (!changedScope || changedScope === scope)) callback();
  };
  listeners.add(notify);
  const host = typeof window === "undefined" ? null : window;
  const refresh = event => notify(event.detail?.scope, event.detail?.sourceId);
  // Source-tagged intra-module notifications have already been delivered above.
  const refreshPlugin = event => {
    if (!localEvents.has(event)) notify(event.detail?.scope, event.detail?.sourceId);
  };
  host?.addEventListener(hostChange, refresh);
  host?.addEventListener(pluginChange, refreshPlugin);
  const channel = typeof host?.BroadcastChannel === "function" ? new host.BroadcastChannel(channelName) : null;
  if (channel) {
    channel.onmessage = event => {
      if (event.data?.originId === moduleOriginId) return;
      notify(event.data?.scope);
    };
  }
  return () => {
    listeners.delete(notify);
    host?.removeEventListener(hostChange, refresh);
    host?.removeEventListener(pluginChange, refreshPlugin);
    channel?.close();
  };
}

export function createRefresh() {
  let current;
  function invalidate() {
    const previous = current;
    current = undefined;
    previous?.abort();
  }
  return {
    invalidate,
    start() {
      invalidate();
      const request = new AbortController();
      current = request;
      return { signal: request.signal, isCurrent: () => current === request };
    },
  };
}

export function conflictBanner({ refresh, latest, draft, retry, canRetry }) {
  return {
    tone: "error",
    title: "版本冲突",
    message: "另一处已修改配置。你的草稿仍在，可先查看差异，再选择怎样继续。",
    actions: [
      { label: "对比差异", run: async box => {
        const snapshot = await latest();
        if (!box.isConnected || !snapshot) return;
        const comparison = box.ownerDocument.createElement("div");
        for (const [title, value] of [["最新配置", snapshot.value], ["你的草稿", draft()]]) {
          const heading = box.ownerDocument.createElement("strong");
          const text = box.ownerDocument.createElement("pre");
          heading.textContent = title;
          text.textContent = JSON.stringify(value, null, 2);
          comparison.append(heading, text);
        }
        box.querySelector(".ekdp-ac-comparison")?.remove();
        comparison.className = "ekdp-ac-comparison";
        box.append(comparison);
        if (canRetry && !canRetry()) return;
        const confirm = box.ownerDocument.createElement("button");
        confirm.type = "button";
        confirm.className = "ekdp-p-btn";
        confirm.textContent = "强制确认：用我的草稿覆盖此版本";
        confirm.addEventListener("click", () => void retry(snapshot.revision));
        comparison.append(confirm);
      } },
      { label: "重新加载最新配置", run: refresh },
    ],
  };
}
