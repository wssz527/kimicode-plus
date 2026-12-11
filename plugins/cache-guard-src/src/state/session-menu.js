import { errorText, stopReasonLabel, summarizePill } from "../model/formatters.js";
import { DEFAULT_LEASE_DURATION_MINUTES, isPolicyEvent, matchesPendingKeepAliveConfirm } from "../model/policy.js";
import { createKeepAliveService } from "../services/keepalive.js";
import { subscribe } from "../services/metrics.js";
import { acquireStyles, bindTheme, createCleanup, createNode, listen } from "../ui/dom.js";
import { mountSessionPopover } from "../ui/session-popover.js";

export function createSessionMenu(ctx, lifecycle) {
  const service = createKeepAliveService(ctx);
  const pills = new Set();
  const pendingSaves = new Map();
  const getActiveId = () => (ctx.activeSessionId?.() || "").trim();
  let activeId = getActiveId();
  let current = null;

  function updatePills() {
    const summary = summarizePill(activeId, service.peek(activeId), service.isLoading(activeId));
    for (const button of pills) {
      button.className = `ekdp-cg-pill is-${summary.tone}`;
      button.title = summary.title;
      button.setAttribute("aria-expanded", String(current?.anchor === button));
      button.querySelector(".ekdp-cg-pill-text").textContent = summary.text;
    }
  }

  function closeMenu(menu, restoreFocus, byHost = false) {
    if (menu.closed) return;
    menu.closed = true;
    menu.closedByHost = byHost;
    if (current?.token === menu.token) current = null;
    menu.resources.dispose();
    const floating = menu.handle;
    menu.handle = null;
    if (!byHost) floating?.dispose?.();
    updatePills();
    if (restoreFocus && menu.focusTarget?.isConnected) menu.focusTarget.focus?.();
  }

  function setTarget(menu, id) {
    Object.assign(menu, {
      id, target: Symbol(id), view: service.peek(id), loading: false, saving: pendingSaves.has(id),
      compacting: false, error: "", readFailed: false, message: "", customizing: false,
      countDraft: "2", durationDraft: String(DEFAULT_LEASE_DURATION_MINUTES), allowWalletDraft: false,
    });
  }

  async function loadMenu(menu, force = false) {
    if (menu.closed || !menu.id) return;
    const { id, target } = menu;
    const generation = ++menu.readGeneration;
    const isCurrent = () => !menu.closed && menu.target === target && menu.readGeneration === generation;
    const request = service.read(id, force);
    menu.loading = !menu.view;
    menu.readFailed = false;
    menu.render?.();
    updatePills();
    try {
      const view = await request;
      if (!isCurrent()) return;
      menu.view = view;
      menu.loading = false;
      menu.render?.();
    } catch (cause) {
      if (!isCurrent()) return;
      menu.loading = false;
      menu.readFailed = true;
      menu.error = `读取会话保活状态失败：${errorText(cause)}`;
      menu.render?.();
    } finally {
      if (!lifecycle.closed) updatePills();
    }
  }

  async function applyMode(menu, mode, options) {
    const targetSessionId = menu.id;
    const target = menu.target;
    if (menu.closed || !targetSessionId || pendingSaves.has(targetSessionId)) return;
    const opts = typeof options === "number"
      ? { targetCount: options }
      : (options && typeof options === "object" ? options : {});
    const request = {
      mode,
      targetCount: opts.targetCount,
      durationMinutes: opts.durationMinutes,
      untilAt: opts.untilAt,
      allowWallet: opts.allowWallet,
      previousLeaseId: menu.view?.leaseId || "",
      previousUntilAt: menu.view?.untilAt || "",
      confirmed: false,
    };
    const stillOpen = () => current?.token === menu.token && menu.target === target && menu.id === targetSessionId;
    pendingSaves.set(targetSessionId, request);
    menu.saving = true;
    menu.message = "";
    menu.error = "";
    menu.readFailed = false;
    menu.render?.();
    try {
      const view = await service.setMode(targetSessionId, mode, opts);
      if (lifecycle.closed) return;
      if (view) updatePills();
      if (request.confirmed) return;
      if (!view) throw new Error("核心没有返回已保存的会话状态。");
      if (mode === "count" && !view.leaseId && view.stoppedReason) {
        if (stillOpen()) {
          menu.view = view;
          menu.saving = false;
          menu.error = view.stoppedDetail || stopReasonLabel(view.stoppedReason) || "保活租约开启失败";
          menu.render?.();
        }
        return;
      }
      if (stillOpen()) closeMenu(menu, true);
    } catch (cause) {
      if (!stillOpen() || request.confirmed) return;
      menu.error = `策略保存结果待确认：${errorText(cause)}`;
      void loadMenu(menu, true);
    } finally {
      if (pendingSaves.get(targetSessionId) === request) pendingSaves.delete(targetSessionId);
      const opened = current;
      if (opened?.id === targetSessionId && opened.saving && !pendingSaves.has(targetSessionId)) {
        opened.saving = false;
        opened.view = service.peek(targetSessionId) ?? opened.view;
        opened.render?.();
      }
    }
  }

  async function compactSession(menu) {
    const targetSessionId = menu.id;
    const target = menu.target;
    if (menu.closed || !targetSessionId || menu.compacting) return;
    const stillOpen = () => current?.token === menu.token && menu.target === target && menu.id === targetSessionId;
    menu.compacting = true;
    menu.error = "";
    menu.message = "";
    menu.render?.();
    try {
      await service.compact(targetSessionId);
      if (lifecycle.closed) return;
      if (stillOpen()) {
        menu.compacting = false;
        menu.message = "已提交手动压缩请求，正在后台更新会话状态";
        menu.render?.();
        void loadMenu(menu, true);
      } else {
        void service.read(targetSessionId, true).then(updatePills, updatePills);
      }
    } catch (cause) {
      if (!stillOpen()) return;
      menu.compacting = false;
      menu.error = `手动压缩失败：${errorText(cause)}`;
      menu.render?.();
    }
  }

  function open(id, anchor, followActive, focusTarget = anchor) {
    if (lifecycle.closed || !ctx.ui?.mount) return { opened: false, sessionId: "" };
    if (current?.id === id && current.anchor === anchor) {
      closeMenu(current, true);
      return { opened: false, sessionId: "" };
    }
    if (current) closeMenu(current, false);
    const menu = {
      token: Symbol("floating"), anchor, focusTarget, followActive, handle: null, closed: false,
      resources: createCleanup(), readGeneration: 0, render: null,
    };
    setTarget(menu, id);
    current = menu;
    updatePills();
    try {
      const handle = ctx.ui.mount("floating", container => {
        if (menu.closed || current?.token !== menu.token) return;
        const view = mountSessionPopover(ctx, container, menu, {
          close: restoreFocus => closeMenu(menu, restoreFocus),
          applyMode: (mode, options) => void applyMode(menu, mode, options),
          compact: () => void compactSession(menu),
          retry: () => void loadMenu(menu, true),
        });
        menu.resources.add(view.dispose);
        if (!menu.closed) {
          menu.render = view.render;
          menu.render();
          void loadMenu(menu);
          if (!menu.closed) view.focus();
        }
        return () => closeMenu(menu, true, true);
      });
      if (!menu.closed) menu.handle = handle;
      else if (!menu.closedByHost) handle?.dispose?.();
    } catch (cause) {
      closeMenu(menu, true);
      ctx.log?.("warn", `打开保活设置失败：${errorText(cause)}`);
    }
    return { opened: !menu.closed, sessionId: menu.closed ? "" : menu.id };
  }

  function syncActive(force = false) {
    if (lifecycle.closed) return;
    const id = getActiveId();
    const changed = activeId !== id;
    activeId = id;
    if (changed && current?.followActive) {
      setTarget(current, id);
      current.render?.();
      if (current.render) void loadMenu(current);
    }
    if (id && [...pills].some(button => button.ownerDocument?.visibilityState !== "hidden")) {
      const request = service.read(id, force);
      void request.then(updatePills, updatePills);
    }
    updatePills();
  }

  lifecycle.add(() => {
    if (current) closeMenu(current, false);
    service.dispose();
    pendingSaves.clear();
  });
  function handleKeepAliveReset() {
    if (lifecycle.closed) return;
    service.invalidateAll?.();
    pendingSaves.clear();
    if (current?.render) void loadMenu(current, true);
    syncActive(true);
    updatePills();
  }
  lifecycle.add(subscribe(ctx, "keepalive", event => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleKeepAliveReset();
      return;
    }
    if (event?.type !== "keepalive.session") return;
    const id = event.sessionId;
    const view = service.acceptLive(id, event.view);
    if (!view) return;
    const request = pendingSaves.get(id);
    if (request && matchesPendingKeepAliveConfirm(request, view)) {
      request.confirmed = true;
      pendingSaves.delete(id);
    }
    if (current?.id === id) {
      current.readGeneration += 1;
      current.view = view;
      current.loading = false;
      if (current.readFailed) current.error = "";
      current.readFailed = false;
      if (request?.confirmed) {
        current.saving = false;
        current.message = "已保存";
      }
      current.render?.();
    }
    updatePills();
  }));
  lifecycle.add(subscribe(ctx, "automation", event => {
    if (lifecycle.closed) return;
    if (event?.type === "keepalive.reset") {
      handleKeepAliveReset();
      return;
    }
    if (!isPolicyEvent(event)) return;
    if (current?.render) void loadMenu(current, true);
    syncActive(true);
  }));
  lifecycle.add(listen(globalThis, "ekd:active-session", () => syncActive()));
  lifecycle.add(listen(globalThis, "ekd:account-switched", () => handleKeepAliveReset()));

  function mountToolbar(element) {
    if (lifecycle.closed) return;
    const resources = createCleanup();
    const doc = element.ownerDocument || document;
    const button = createNode(doc, "button", "ekdp-cg-pill is-muted");
    button.type = "button";
    button.setAttribute("aria-haspopup", "dialog");
    const svgNamespace = "http://www.w3.org/2000/svg";
    const icon = doc.createElementNS(svgNamespace, "svg");
    for (const [name, value] of Object.entries({
      width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) icon.setAttribute(name, String(value));
    const clock = doc.createElementNS(svgNamespace, "path");
    clock.setAttribute("d", "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-5v5l3 2");
    icon.append(clock);
    const dot = createNode(doc, "span", "ekdp-cg-pill-dot");
    dot.setAttribute("aria-hidden", "true");
    button.append(icon, dot, createNode(doc, "span", "ekdp-cg-pill-text", "缓存保活"));
    element.append(button);
    pills.add(button);
    const dispose = () => resources.dispose();
    resources.add(() => {
      pills.delete(button);
      if (current?.anchor === button) closeMenu(current, false);
      button.remove();
    });
    resources.add(acquireStyles(element));
    resources.add(bindTheme(ctx, button));
    resources.add(listen(button, "click", event => {
      event.preventDefault();
      event.stopPropagation();
      open(getActiveId(), button, true);
    }));
    resources.add(listen(doc, "visibilitychange", () => {
      if (doc.visibilityState !== "hidden") syncActive(true);
    }));
    syncActive();
    return dispose;
  }

  return {
    mountToolbar,
    runCommand(args) {
      const explicit = typeof args === "string" ? args.trim() : (typeof args?.sessionId === "string" ? args.sessionId.trim() : "");
      const trigger = [...pills].find(button => {
        const root = button.getRootNode?.();
        return button.isConnected && (root?.activeElement === button || button.ownerDocument?.activeElement === button);
      });
      const anchor = trigger ?? [...pills].find(button => button.isConnected);
      const doc = anchor?.ownerDocument ?? globalThis.document;
      const focusTarget = trigger ?? doc?.activeElement;
      return open(explicit || getActiveId(), anchor, !explicit, focusTarget === doc?.body ? anchor : focusTarget);
    },
  };
}
