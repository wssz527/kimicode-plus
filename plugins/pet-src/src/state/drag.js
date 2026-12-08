import { EDGE_MARGIN, clamp } from "../model/constants.js";

export function createDragController({
  bodyBtn,
  win,
  doc,
  isDisposed = () => false,
  getPosition,
  getSize,
  getViewport,
  getDockToEdge,
  clampPosition,
  setPosition,
  setFacing,
  setDragging,
  setSnapping,
  stopPatrol,
  persistPosition,
  syncFloating,
  renderAllCanvases,
  syncLoop,
  scheduleTimeout,
  onSingleClick,
  onDoubleClick,
} = {}) {
  let dragState = null;
  let lastClickAt = 0;

  function releaseCaptureSafely(pointerId) {
    if (pointerId === undefined || pointerId === null) return;
    try {
      if (typeof bodyBtn?.hasPointerCapture === "function") {
        if (bodyBtn.hasPointerCapture(pointerId)) {
          bodyBtn.releasePointerCapture?.(pointerId);
        }
      } else {
        bodyBtn?.releasePointerCapture?.(pointerId);
      }
    } catch {}
  }

  function detachWindowListeners() {
    win?.removeEventListener?.("pointermove", onPointerMove);
    win?.removeEventListener?.("pointerup", onPointerUp);
    win?.removeEventListener?.("pointercancel", onPointerCancel);
    win?.removeEventListener?.("blur", onWindowBlur);
    doc?.removeEventListener?.("visibilitychange", onVisibilityChange);
    bodyBtn?.removeEventListener?.("lostpointercapture", onLostPointerCapture);
  }

  function finalizeDrag({ cancelled = false, allowClick = false, commitPosition = true } = {}) {
    if (!dragState) {
      // Defensive guarantee: never leave stale dragging flag behind.
      setDragging?.(false);
      return;
    }
    const { pointerId, moved } = dragState;
    dragState = null;

    detachWindowListeners();
    releaseCaptureSafely(pointerId);
    setDragging?.(false);

    if (moved) {
      if (commitPosition && !isDisposed()) {
        const pos = getPosition();
        const size = getSize();
        const vp = getViewport();
        if (getDockToEdge()) {
          const centerX = pos.x + size / 2;
          const dockSide = centerX < vp.width / 2 ? "left" : "right";
          setSnapping?.(true);
          setPosition(clampPosition({ x: pos.x, y: pos.y, dockSide }));
          setFacing?.(dockSide === "left" ? 1 : -1);
          scheduleTimeout?.(() => {
            setSnapping?.(false);
            syncFloating?.();
          }, 240);
        } else {
          setPosition(clampPosition({ ...pos, dockSide: "free" }));
        }
        void persistPosition?.();
      } else {
        setSnapping?.(false);
      }
      if (!isDisposed()) {
        syncFloating?.();
        renderAllCanvases?.();
        syncLoop?.();
      }
      return;
    }

    if (!isDisposed()) {
      syncFloating?.();
      syncLoop?.();
    }

    if (cancelled || !allowClick || isDisposed()) {
      return;
    }

    const now = Date.now();
    if (now - lastClickAt <= 320) {
      lastClickAt = 0;
      onDoubleClick?.();
    } else {
      lastClickAt = now;
      onSingleClick?.();
    }
  }

  function onPointerMove(e) {
    if (!dragState || e.pointerId !== dragState.pointerId || isDisposed()) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    if (!dragState.moved && Math.hypot(dx, dy) >= 5) {
      dragState.moved = true;
      setDragging?.(true);
      setSnapping?.(false);
      stopPatrol?.();
    }
    if (dragState.moved) {
      const size = getSize();
      const vp = getViewport();
      const nextX = clamp(dragState.originX + dx, EDGE_MARGIN, Math.max(EDGE_MARGIN, vp.width - size - EDGE_MARGIN));
      const nextY = clamp(dragState.originY + dy, EDGE_MARGIN, Math.max(EDGE_MARGIN, vp.height - size - EDGE_MARGIN));
      setPosition({ x: Math.round(nextX), y: Math.round(nextY), dockSide: "free" });
      if (Math.abs(dx) > 4) setFacing?.(dx < 0 ? -1 : 1);
      syncFloating?.();
      renderAllCanvases?.();
    }
  }

  function onPointerUp(e) {
    if (!dragState || (e?.pointerId !== undefined && e.pointerId !== dragState.pointerId)) return;
    finalizeDrag({ cancelled: false, allowClick: true, commitPosition: true });
  }

  function onPointerCancel(e) {
    if (!dragState || (e?.pointerId !== undefined && e.pointerId !== dragState.pointerId)) return;
    finalizeDrag({ cancelled: true, allowClick: false, commitPosition: true });
  }

  function onWindowBlur() {
    if (!dragState) return;
    finalizeDrag({ cancelled: true, allowClick: false, commitPosition: true });
  }

  function onVisibilityChange() {
    if (!dragState) return;
    if (doc?.visibilityState === "hidden") {
      finalizeDrag({ cancelled: true, allowClick: false, commitPosition: true });
    }
  }

  function onLostPointerCapture(e) {
    if (!dragState) return;
    if (e?.pointerId !== undefined && e.pointerId !== dragState.pointerId) return;
    finalizeDrag({ cancelled: true, allowClick: false, commitPosition: true });
  }

  function onPointerDown(e) {
    if ((e.button !== undefined && e.button !== 0) || isDisposed()) return;
    if (dragState) {
      finalizeDrag({ cancelled: true, allowClick: false, commitPosition: true });
    }
    e.preventDefault?.();
    const pos = getPosition();
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    try { bodyBtn?.setPointerCapture?.(e.pointerId); } catch {}
    win?.addEventListener?.("pointermove", onPointerMove);
    win?.addEventListener?.("pointerup", onPointerUp);
    win?.addEventListener?.("pointercancel", onPointerCancel);
    win?.addEventListener?.("blur", onWindowBlur);
    doc?.addEventListener?.("visibilitychange", onVisibilityChange);
    bodyBtn?.addEventListener?.("lostpointercapture", onLostPointerCapture);
  }

  bodyBtn?.addEventListener?.("pointerdown", onPointerDown);

  return {
    isActive() {
      return Boolean(dragState);
    },
    cancel() {
      finalizeDrag({ cancelled: true, allowClick: false, commitPosition: false });
    },
    destroy() {
      bodyBtn?.removeEventListener?.("pointerdown", onPointerDown);
      finalizeDrag({ cancelled: true, allowClick: false, commitPosition: false });
    },
  };
}
