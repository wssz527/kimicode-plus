function headerAllowsTidy(header) {
  if (!header) return false;
  const allowed = new Set();
  for (const selector of [".ch-brand", ".ch-collapse"]) {
    const element = header.querySelector(selector);
    if (!element) continue;
    for (let node = element; node && node !== header; node = node.parentElement) allowed.add(node);
    element.querySelectorAll("*").forEach((node) => allowed.add(node));
  }
  return ![...header.querySelectorAll("*")].some((element) => {
    if (allowed.has(element)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function nodeContainsHeader(node, header) {
  return node === header || Boolean(node?.matches?.(".ch") || node?.querySelector?.(".ch"));
}

function nodeContainsSidebar(node, header) {
  return nodeContainsHeader(node, header)
    || Boolean(node?.matches?.("aside.side") || node?.querySelector?.("aside.side"));
}

export function createSidebarTidy() {
  const original = document.documentElement.classList.contains("ksb-sidebar-tidy");
  let enabled = false;
  let header;
  let parent;
  let watchingRoot = false;
  let safe;
  let pending;
  let disposed = false;
  const observer = new MutationObserver(invalidate);

  function apply() {
    pending = undefined;
    if (disposed || document.hidden) return;
    const nextHeader = document.querySelector("aside.side .ch");
    const nextParent = nextHeader?.parentElement || document.querySelector("aside.side > .col");
    const needRoot = !nextHeader && !nextParent;
    if (header !== nextHeader || parent !== nextParent || watchingRoot !== needRoot) {
      observer.disconnect();
      header = nextHeader;
      parent = nextParent;
      watchingRoot = needRoot;
      safe = undefined;
      if (parent) observer.observe(parent, { childList: true, subtree: !header });
      if (header) observer.observe(header, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ["class", "hidden", "style", "aria-hidden"]
      });
      if (needRoot) {
        const root = document.body || document.documentElement;
        if (root) observer.observe(root, { childList: true, subtree: true });
      }
    }
    safe ??= headerAllowsTidy(header);
    document.documentElement.classList.toggle("ksb-sidebar-tidy", safe);
  }

  function invalidate(records = []) {
    if (!enabled || disposed) return;
    if (watchingRoot) {
      if (records.length && !records.some((record) =>
        [...record.addedNodes].some((node) => nodeContainsSidebar(node, header))
      )) return;
    } else if (!header || header.isConnected) {
      if (records.length && records.every((record) => record.target === parent
        && ![...record.addedNodes, ...record.removedNodes].some((node) => nodeContainsHeader(node, header)))) return;
    }
    safe = undefined;
    if (pending == null && !document.hidden) pending = setTimeout(apply, 80);
  }

  function stop() {
    clearTimeout(pending);
    pending = header = parent = safe = undefined;
    watchingRoot = false;
    observer.disconnect();
    if (original) document.documentElement.classList.add("ksb-sidebar-tidy");
    else document.documentElement.classList.remove("ksb-sidebar-tidy");
  }

  return {
    sync(next) {
      if (disposed || next === enabled) return;
      enabled = next;
      if (enabled) apply();
      else stop();
    },
    visibilityChanged() {
      clearTimeout(pending);
      pending = undefined;
      if (enabled && !document.hidden) apply();
    },
    dispose() {
      disposed = true;
      stop();
    }
  };
}
