import { clamp } from "../model/constants.js";

export function createAnimationLoop({
  isDisposed,
  hasVisibleSurface,
  isReducedMotion,
  needsWalkRaf,
  canPatrolWake,
  getDisplayAction,
  resolveFps,
  getPatrolNextSwitchAt,
  stepPatrol,
  advanceFrame,
  onPatrolMoved,
  renderAllCanvases,
  scheduleTimeout,
  clearTrackedTimeout,
} = {}) {
  let rafId = 0;
  let animTimer = null;
  let patrolTimer = null;
  let mode = "stopped";
  let lastTickAt = 0;
  let lastFrameStepAt = 0;
  let startCount = 0;

  function clearTimers() {
    clearTrackedTimeout(animTimer);
    animTimer = null;
    clearTrackedTimeout(patrolTimer);
    patrolTimer = null;
    if (rafId) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function stop() {
    clearTimers();
    mode = "stopped";
  }

  function schedulePatrolWake() {
    clearTrackedTimeout(patrolTimer);
    patrolTimer = null;
    if (isDisposed() || !hasVisibleSurface() || isReducedMotion() || !canPatrolWake()) return;
    const delay = clamp((getPatrolNextSwitchAt() || Date.now()) - Date.now(), 250, 15000);
    patrolTimer = scheduleTimeout(() => {
      patrolTimer = null;
      if (isDisposed() || !hasVisibleSurface() || isReducedMotion()) {
        stop();
        return;
      }
      const moved = stepPatrol(Date.now(), 0.05);
      if (moved) onPatrolMoved?.();
      renderAllCanvases?.();
      if (needsWalkRaf()) {
        start("raf");
      } else {
        schedulePatrolWake();
      }
    }, delay);
  }

  function scheduleFrameStep() {
    clearTrackedTimeout(animTimer);
    animTimer = null;
    if (isDisposed() || !hasVisibleSurface() || isReducedMotion()) {
      stop();
      return;
    }
    const fps = resolveFps(getDisplayAction());
    const frameIntervalMs = Math.max(42, Math.round(1000 / fps));
    animTimer = scheduleTimeout(() => {
      animTimer = null;
      if (isDisposed() || !hasVisibleSurface() || isReducedMotion()) {
        stop();
        return;
      }
      advanceFrame();
      renderAllCanvases?.();
      if (needsWalkRaf()) {
        start("raf");
      } else {
        scheduleFrameStep();
      }
    }, frameIntervalMs);
  }

  function start(targetMode) {
    clearTimers();
    if (isDisposed() || !hasVisibleSurface()) {
      mode = "stopped";
      return;
    }
    if (isReducedMotion()) {
      mode = "stopped";
      renderAllCanvases?.();
      return;
    }

    startCount += 1;
    mode = targetMode;

    if (targetMode === "raf" && typeof requestAnimationFrame === "function") {
      lastTickAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      lastFrameStepAt = lastTickAt;

      const tick = now => {
        if (isDisposed()) return;
        rafId = 0;
        if (!hasVisibleSurface() || isReducedMotion()) {
          stop();
          if (hasVisibleSurface()) renderAllCanvases?.();
          return;
        }

        const dtSec = clamp((now - lastTickAt) / 1000, 0, 0.1);
        lastTickAt = now;

        const moved = stepPatrol(Date.now(), dtSec);
        if (moved) onPatrolMoved?.();

        const fps = resolveFps(getDisplayAction());
        const frameIntervalMs = 1000 / fps;
        if (now - lastFrameStepAt >= frameIntervalMs) {
          lastFrameStepAt = now;
          advanceFrame();
          renderAllCanvases?.();
        }

        if (needsWalkRaf()) {
          rafId = requestAnimationFrame(tick);
        } else {
          mode = "timer";
          renderAllCanvases?.();
          scheduleFrameStep();
          schedulePatrolWake();
        }
      };

      rafId = requestAnimationFrame(tick);
      return;
    }

    mode = "timer";
    scheduleFrameStep();
    schedulePatrolWake();
  }

  // P2-03: Idempotent reconcile — never tears down and restarts an already-running loop on status events.
  function sync({ forceRestart = false } = {}) {
    if (isDisposed()) {
      stop();
      return;
    }
    if (!hasVisibleSurface()) {
      if (mode !== "stopped") stop();
      return;
    }
    if (isReducedMotion()) {
      if (mode !== "stopped") stop();
      renderAllCanvases?.();
      return;
    }
    const desiredMode = needsWalkRaf() ? "raf" : "timer";
    if (!forceRestart && mode === desiredMode) {
      if (mode === "timer" && !patrolTimer && canPatrolWake()) {
        schedulePatrolWake();
      }
      return;
    }
    start(desiredMode);
  }

  return {
    sync,
    stop,
    getMode() {
      return mode;
    },
    getStartCount() {
      return startCount;
    },
  };
}
