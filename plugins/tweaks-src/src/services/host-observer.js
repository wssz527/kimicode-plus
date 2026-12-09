export function getHostDomObserver() {
  try {
    return globalThis[Symbol.for("ekdp.dom-observer.v1")] || null;
  } catch {
    return null;
  }
}

export function observeHostDom(options, callback) {
  const bus = getHostDomObserver();
  if (typeof bus?.observe !== "function") return null;
  try {
    const dispose = bus.observe(options, callback);
    return typeof dispose === "function" ? dispose : null;
  } catch {
    return null;
  }
}

export function recordIsManaged(record) {
  const target = record?.target;
  if (target?.nodeType === 1 && target.closest?.("[data-ekdp-managed]")) return true;
  for (const node of [...(record?.addedNodes || []), ...(record?.removedNodes || [])]) {
    if (node?.nodeType === 1 && (node.matches?.("[data-ekdp-managed]") || node.closest?.("[data-ekdp-managed]"))) return true;
  }
  return false;
}

export function createDirectionalObserver(docProvider, options, callback) {
  const doc = docProvider();
  if (!doc) return { dispose() {}, supported: false };
  let dispose = null;
  let disposed = false;
  let observer = null;
  const Observer = (doc.defaultView || globalThis).MutationObserver;
  const deliver = (records) => {
    if (disposed || !records?.length) return;
    const filtered = records.filter((record) => !recordIsManaged(record));
    if (filtered.length) callback(filtered);
  };
  const refresh = () => {
    if (disposed || !options.target) return;
    dispose?.();
    dispose = null;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    dispose = observeHostDom({ ...options, target: options.target }, deliver);
    if (dispose || typeof Observer !== "function" || options.target.isConnected === false) return;
    observer = new Observer(deliver);
    observer.observe(options.target, options);
  };
  refresh();
  return {
    supported: true,
    refresh,
    dispose() {
      if (disposed) return;
      disposed = true;
      dispose?.();
      observer?.disconnect();
      dispose = null;
      observer = null;
    },
  };
}

export function isVisibleDocument(docProvider = () => globalThis.document) {
  const doc = docProvider();
  return Boolean(doc && doc.hidden !== true && doc.visibilityState !== "hidden");
}

export function hasDocumentFocus(docProvider = () => globalThis.document) {
  const doc = docProvider();
  const view = doc?.defaultView || globalThis;
  if (!doc || typeof view.hasFocus !== "function") return true;
  return view.hasFocus() !== false;
}

export function shouldAnimate(docProvider = () => globalThis.document) {
  return isVisibleDocument(docProvider) && hasDocumentFocus(docProvider);
}

export function setLayerPaused(layer, paused) {
  if (!layer) return;
  layer.dataset.paused = paused ? "1" : "0";
  if (layer.hasAttribute?.("data-ekdp-skin-particles") || layer.hasAttribute?.("data-ekdp-composer-fx")) layer.hidden = paused;
}
