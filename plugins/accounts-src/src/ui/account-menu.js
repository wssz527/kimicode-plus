import { bindTheme, createNode } from "./common.js";
import { closeAccountMenu, isSafeAvatarUrl, readAccounts } from "../services/accounts.js";

export function mountAccountMenu(ctx, container, styles, quickSwitch, cache) {
  const doc = container?.ownerDocument || document;
  const releaseStyle = styles.acquire(container);
  const lifecycle = new AbortController();
  let disposed = false;
  let inFlight = false;
  let pendingRefresh = false;
  let eventHandle = null;
  let renderedDigest = "";
  let stopTheme;

  function clearMenu() {
    stopTheme?.();
    stopTheme = undefined;
    renderedDigest = "";
    if (typeof container.replaceChildren === "function") {
      container.replaceChildren();
    } else if (Array.isArray(container.children)) {
      for (const child of [...container.children]) {
        child.remove?.();
      }
    }
  }

  function renderAccounts(list) {
    if (disposed) return;
    const accounts = Array.isArray(list) ? list : [];
    if (accounts.length === 0) {
      clearMenu();
      return;
    }
    const digest = JSON.stringify(
      accounts.map((acc) => [
        acc?.id || "",
        acc?.label || "",
        acc?.nickname || "",
        acc?.userId || "",
        Boolean(acc?.current),
        acc?.status || "",
        acc?.avatar || "",
        acc?.plan || "",
      ]),
    );
    if (digest === renderedDigest && container.querySelector?.("[data-ekdp-account-menu]")) {
      return;
    }
    clearMenu();
    renderedDigest = digest;

    const group = createNode(doc, "div", "ekdp-acc-menu-group");
    group.dataset.ekdpAccountMenu = "true";
    stopTheme = bindTheme(ctx, group);

    const sep = createNode(doc, "div", "ui-menu-sep ekdp-acc-menu-sep");
    sep.setAttribute("role", "separator");
    group.append(sep);

    const title = createNode(doc, "div", "ekdp-acc-menu-title", "切换账号");
    group.append(title);

    for (const acc of accounts) {
      if (!acc || typeof acc !== "object") continue;
      const displayName = acc.label || acc.nickname || acc.userId || "";
      const initial = ((displayName || "K").trim()[0] || "K").toUpperCase();
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "ui-menu-item ekdp-acc-menu-item";
      if (acc.id) btn.dataset.ekdpAccountQuickId = String(acc.id);

      const makeFallback = () => {
        const span = createNode(doc, "span", "ekdp-acc-menu-avatar is-fallback");
        span.setAttribute("aria-hidden", "true");
        span.textContent = initial;
        return span;
      };

      if (isSafeAvatarUrl(acc.avatar)) {
        const img = createNode(doc, "img", "ekdp-acc-menu-avatar");
        img.src = acc.avatar.trim();
        img.alt = "";
        img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => {
          const fallback = makeFallback();
          if (typeof img.replaceWith === "function") img.replaceWith(fallback);
          else if (img.parentNode && typeof img.parentNode.replaceChild === "function") {
            img.parentNode.replaceChild(fallback, img);
          }
        }, { once: true });
        btn.append(img);
      } else {
        btn.append(makeFallback());
      }

      const name = createNode(doc, "span", "ekdp-acc-menu-name", displayName);
      btn.append(name);

      if (acc.current) {
        const check = createNode(doc, "span", "ekdp-acc-menu-check", "✓");
        btn.append(check);
      } else if (acc.status === "relogin_required") {
        const meta = createNode(doc, "span", "ekdp-acc-menu-meta", "需重登");
        btn.append(meta);
      } else if (acc.plan) {
        const meta = createNode(doc, "span", "ekdp-acc-menu-meta", String(acc.plan));
        btn.append(meta);
      }

      btn.addEventListener("click", (event) => {
        event?.preventDefault?.();
        event?.stopPropagation?.();
        closeAccountMenu(ctx, doc);
        if (!acc.current && acc.id) {
          quickSwitch.open(acc.id);
        }
      });
      group.append(btn);
    }

    container.append(group);
  }

  async function refresh() {
    if (disposed) return;
    pendingRefresh = true;
    if (inFlight) return;
    inFlight = true;
    try {
      while (pendingRefresh && !disposed) {
        pendingRefresh = false;
        try {
          const next = await readAccounts(ctx.core, lifecycle.signal);
          if (disposed || pendingRefresh) continue;
          const list = Array.isArray(next.accounts) ? next.accounts : [];
          cache.accounts = list;
          renderAccounts(list);
        } catch {
          // Preserve the existing native menu when the account list is unavailable.
        }
      }
    } finally {
      inFlight = false;
    }
  }

  try {
    eventHandle = ctx.events?.on?.("accounts", () => void refresh()) || null;
  } catch {
    // The menu can still read the list when opened.
  }

  if (Array.isArray(cache.accounts) && cache.accounts.length > 0) {
    renderAccounts(cache.accounts);
  }
  void refresh();

  return function disposeAccountMenu() {
    if (disposed) return;
    disposed = true;
    lifecycle.abort();
    eventHandle?.dispose?.();
    eventHandle = null;
    clearMenu();
    releaseStyle();
  };
}

