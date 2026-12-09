export function getHostDomObserver() {
  try {
    return globalThis[Symbol.for("ekdp.dom-observer.v1")] || null;
  } catch {
    return null;
  }
}

// Single observation channel: the host bus owns MutationObservers and the
// data-ekdp-managed filter. Subscribers only ever receive unmanaged records.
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
