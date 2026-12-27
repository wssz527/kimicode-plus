import { ACTION_LABELS } from "../model/constants.js";
import { createDragController } from "../state/drag.js";
import { createFloatingBubble } from "./bubble.js";
import { el, observeHostTheme } from "./dom.js";

export function createFloatingPetRenderer(runtime, floatingCss) {
  const { ctx, state } = runtime;

  return function renderFloatingPet(element) {
    const doc = element.ownerDocument || document;
    const win = doc.defaultView || globalThis;

    element.style.pointerEvents = "none";
    element.style.position = "fixed";
    element.style.inset = "0";
    element.style.zIndex = "9020";

    const host = doc.createElement("div");
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;";
    host.classList.add("ekdp-pet-floating");
    const style = doc.createElement("style");
    style.textContent = floatingCss;

    const stage = doc.createElement("div");
    stage.className = "pet-stage";

    const bubble = createFloatingBubble({
      doc,
      onOpenSession: sessionId => void runtime.openSessionById(sessionId),
      onDismiss: key => {
        state.dismissedBubbleKey = key;
        syncFloating();
      },
    });

    const bodyBtn = doc.createElement("button");
    bodyBtn.type = "button";
    bodyBtn.className = "pet-body-btn";

    const canvas = doc.createElement("canvas");
    canvas.className = "pet-canvas";

    const statusDot = doc.createElement("span");
    statusDot.className = "pet-status-dot";
    statusDot.setAttribute("aria-hidden", "true");

    bodyBtn.append(canvas, statusDot);

    const miniBar = el(doc, "div", { class: "pet-mini-bar", role: "toolbar", "aria-label": "桌面宠物快捷操作" }, [
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "看看任务",
        title: "看看当前已读任务状态",
        onClick: e => {
          e.stopPropagation();
          if (runtime.isDisposed()) return;
          runtime.inspectTaskStatus();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "图集",
        title: "打开桌面宠物图集与设置面板",
        onClick: e => {
          e.stopPropagation();
          runtime.getPanelHandle()?.open?.();
          void runtime.refreshBlobList();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "尺寸",
        title: "切换宠物显示尺寸（小 / 中 / 大）",
        onClick: e => {
          e.stopPropagation();
          runtime.cycleSize();
        },
      }),
      el(doc, "button", {
        type: "button",
        class: "pet-mini-btn",
        text: "隐藏",
        title: "暂时隐藏桌面宠物（可通过命令或右侧面板唤出）",
        onClick: e => {
          e.stopPropagation();
          void runtime.updateSettings({ visible: false });
        },
      }),
    ]);

    stage.append(bubble.element, bodyBtn, miniBar);
    host.append(style, stage);
    element.replaceChildren(host);

    const stopTheme = observeHostTheme(ctx, host, scheme => {
      runtime.setFloatingScheme(scheme);
      host.setAttribute("data-scheme", scheme);
      runtime.renderAllCanvases();
    });

    const dragController = createDragController({
      bodyBtn,
      win,
      doc,
      isDisposed: () => runtime.isDisposed(),
      getPosition: () => ({ ...state.position, x: state.position.x + (stage.offsetLeft || 0) }),
      getSize: () => runtime.getPetPixelSize(),
      getViewport: () => runtime.getViewportSize(),
      getDockToEdge: () => state.settings.dockToEdge,
      clampPosition: pos => runtime.clampPosition(pos),
      setPosition: pos => { state.position = pos; },
      setFacing: dir => { state.facing = dir; },
      setDragging: flag => { state.dragging = Boolean(flag); },
      setSnapping: flag => { state.snapping = Boolean(flag); },
      stopPatrol: () => { state.patrolMode = "idle"; },
      persistPosition: () => runtime.persistPosition(),
      syncFloating: () => syncFloating(),
      renderAllCanvases: () => runtime.renderAllCanvases(),
      syncLoop: () => runtime.syncAnimationLoop(),
      scheduleTimeout: (fn, delay) => runtime.scheduleTimeout(fn, delay),
      onSingleClick: () => {
        const current = runtime.getCurrentBubble();
        if (current?.sessionId) {
          void runtime.openSessionById(current.sessionId);
        } else {
          runtime.triggerPlayfulInteraction(false);
        }
      },
      onDoubleClick: () => {
        runtime.triggerPlayfulInteraction(true);
      },
    });

    function onContextMenu(e) {
      if (runtime.isDisposed()) return;
      e.preventDefault();
      e.stopPropagation();
      runtime.inspectTaskStatus();
    }
    bodyBtn.addEventListener("contextmenu", onContextMenu);

    bodyBtn.addEventListener("keydown", e => {
      if (runtime.isDisposed()) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const current = runtime.getCurrentBubble();
        if (current?.sessionId) {
          void runtime.openSessionById(current.sessionId);
        } else {
          runtime.triggerTempAction("happy", "收到互动！", 1800);
        }
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        const step = e.shiftKey ? 32 : 12;
        const dx = e.key === "ArrowLeft" ? -step : (e.key === "ArrowRight" ? step : 0);
        const dy = e.key === "ArrowUp" ? -step : (e.key === "ArrowDown" ? step : 0);
        state.position = runtime.clampPosition({
          x: state.position.x + (stage.offsetLeft || 0) + dx,
          y: state.position.y + dy,
          dockSide: "free",
        });
        void runtime.persistPosition();
        syncFloating();
      }
    });

    function syncFloating() {
      if (runtime.isDisposed()) return;
      const size = runtime.getPetPixelSize();
      const vp = runtime.getViewportSize();
      const x = Math.round(state.position.x ?? (vp.width - size - 24));
      const y = Math.round(state.position.y ?? (vp.height - size - 96));

      stage.classList.toggle("is-hidden", !state.settings.visible);
      stage.classList.toggle("is-dragging", state.dragging);
      stage.classList.toggle("is-snapping", state.snapping && !state.dragging && !runtime.isReducedMotion());
      stage.style.setProperty?.("--pet-x", `${x}px`);
      stage.style.setProperty?.("--pet-size", `${size}px`);
      stage.style.transform = `translate3d(${x}px, ${y}px, 0)`;

      bodyBtn.classList.toggle("is-dragging", state.dragging);
      bodyBtn.style.width = `${size}px`;
      bodyBtn.style.height = `${size}px`;

      const action = runtime.getFloatingDisplayAction();
      const actionText = ACTION_LABELS[action] || "待机";
      const approvalCount = state.sessions.approvals.length;
      const pollingSuffix = state.syncHealth.mode === "polling" ? " · 非实时定时同步中" : "";
      bodyBtn.setAttribute(
        "aria-label",
        approvalCount > 0
          ? `桌面宠物：${approvalCount} 个待审批，点击或按回车跳转对话，可拖拽移动`
          : `桌面宠物（${actionText}），单击互动，右键看看任务，拖拽可移动位置`,
      );
      bodyBtn.title = approvalCount > 0
        ? `${approvalCount} 个待审批 · 点击前往对话${pollingSuffix}`
        : `桌面宠物 · ${actionText}（单击互动 / 右键看看任务 / 拖拽移动）${pollingSuffix}`;

      statusDot.className = "pet-status-dot";
      if (state.settings.linkSessions) {
        if (state.sessions.approvals.length > 0) statusDot.classList.add("is-approve");
        else if (state.sessions.errors.length > 0) statusDot.classList.add("is-error");
        else if (state.sessions.running.length > 0) statusDot.classList.add("is-work");
      }

      const activeBubble = runtime.getCurrentBubble();
      const nearTop = y < 68;
      const nearBottom = y + size > vp.height - 54;
      const onLeftHalf = x + size / 2 < vp.width / 2;

      const bubbleIsBelow = Boolean(activeBubble && nearTop);
      const bubbleIsAbove = Boolean(activeBubble && !nearTop);
      const wantsMiniAbove = nearBottom && !nearTop;
      const miniCollidesWithBubble = Boolean(activeBubble) && (
        (bubbleIsAbove && wantsMiniAbove) || (bubbleIsBelow && !wantsMiniAbove)
      );

      miniBar.classList.toggle("pos-above", !miniCollidesWithBubble && wantsMiniAbove);
      miniBar.classList.toggle("pos-side-right", miniCollidesWithBubble && onLeftHalf);
      miniBar.classList.toggle("pos-side-left", miniCollidesWithBubble && !onLeftHalf);
      const availableMiniWidth = miniCollidesWithBubble
        ? (onLeftHalf ? vp.width - (x + size) - 16 : x - 16)
        : vp.width - 16;
      miniBar.style.flexWrap = "wrap";
      miniBar.style.justifyContent = "center";
      miniBar.style.maxWidth = `${Math.max(88, Math.min(vp.width - 16, availableMiniWidth))}px`;

      bubble.sync(activeBubble, { onLeftHalf, nearTop });
    }

    runtime.setFloatingBinding(canvas, syncFloating);
    syncFloating();
    runtime.renderAllCanvases();
    runtime.syncSessionVisibility();
    runtime.syncAnimationLoop();

    return () => {
      bodyBtn.removeEventListener("contextmenu", onContextMenu);
      dragController.destroy();
      stopTheme();
      runtime.clearFloatingBinding(canvas, syncFloating);
      runtime.syncSessionVisibility();
      runtime.releaseInvisibleResources();
      runtime.syncAnimationLoop();
      host.remove();
    };
  };
}
