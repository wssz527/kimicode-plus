/**
 * Monitor 测试的激活入口桩：桥接 helpers/monitor-dom 的 mini DOM 与被测模块，
 * 提供可复用的 ctx 构造与 rive 桩。
 */
import { makeMiniNode, type MiniNode } from "./monitor-dom.js";

/** renderer.js 在模块求值期就会触碰 rive：给一个可清理计数的桩。 */
export function stubRive(runtime: Record<string, any>) {
  let cleanups = 0;
  const riveStub = {
    RuntimeLoader: { setWasmUrl() {}, setWasmFallbackUrl() {} },
    Fit: { Contain: "contain" },
    Alignment: { Center: "center" },
    Rive: class {
      cleanup() { cleanups += 1; }
      stop() {}
      play() {}
      startRendering() {}
      stopRendering() {}
    },
  };
  const original = runtime.rive;
  runtime.rive = riveStub;
  return {
    cleanups: () => cleanups,
    restore() {
      if (original === undefined) delete runtime.rive;
      else runtime.rive = original;
    },
  };
}

export function stubRiveCanvasElement(runtime: Record<string, any>) {
  const originalGetById = runtime.document.getElementById;
  const canvasNode: MiniNode = makeMiniNode("canvas", { id: "ksb-pet-canvas" });
  runtime.document.getElementById = (id: string) => {
    if (id === "ksb-pet-canvas") return canvasNode;
    return originalGetById(id);
  };
  return {
    canvasNode,
    restore() {
      runtime.document.getElementById = originalGetById;
    },
  };
}

/**
 * 带状态机的 Rive 桩：镜像 vendored rive.js 的生命周期语义——
 * play() 置 isPlaying 并记录命名动画，stop() 清空，stopRendering/startRendering
 * 只记录不改变播放状态（与运行时一致：stopRendering 不打断播放标记）。
 * onLoad 在微任务中触发（真实运行时在 wasm 装载完成后异步回调），
 * onStop 由测试按一次性动画的自然结束手动派发。
 */
export function stubRiveLifecycle(runtime: Record<string, any>) {
  const instances: Array<Record<string, any>> = [];
  const original = runtime.rive;
  runtime.rive = {
    RuntimeLoader: { setWasmUrl() {}, setWasmFallbackUrl() {} },
    Fit: { Contain: "contain" },
    Alignment: { Center: "center" },
    Rive: class {
      loaded = false;
      isPlaying = false;
      playingAnimationNames: string[] = [];
      animator = { isPaused: false };
      calls: string[] = [];
      config: Record<string, any>;
      constructor(config: Record<string, any>) {
        this.config = config;
        instances.push(this);
        queueMicrotask(() => {
          if (!this.config.onLoad) return;
          this.loaded = true;
          this.config.onLoad();
        });
      }
      stop() {
        this.calls.push("stop");
        this.isPlaying = false;
        this.playingAnimationNames = [];
      }
      play(name: string) {
        this.calls.push(`play:${name}`);
        this.isPlaying = true;
        this.playingAnimationNames = [name];
      }
      startRendering() {
        this.calls.push("startRendering");
      }
      stopRendering() {
        this.calls.push("stopRendering");
      }
      drawFrame() {
        this.calls.push("drawFrame");
      }
      cleanup() {
        this.calls.push("cleanup");
      }
      finish(motion: string) {
        this.calls.push(`finish:${motion}`);
        this.isPlaying = false;
        this.playingAnimationNames = [];
        this.config.onStop?.({ data: [motion] });
      }
    },
  };
  return {
    instances,
    latest() {
      return instances.at(-1);
    },
    restore() {
      if (original === undefined) delete runtime.rive;
      else runtime.rive = original;
    },
  };
}

export type MonitorStore = Map<string, unknown>;

export function monitorPluginCtx(
  runtime: Record<string, any>,
  store: MonitorStore,
  disposers: Array<() => void>,
  options: { coreRequest?: (action: string, params?: any) => any; activeSessionId?: () => string } = {},
) {
  return {
    log() {},
    storage: {
      list: async () => [...store.keys()],
      get: async (k: string) => store.get(k),
      set: async (k: string, v: unknown) => { store.set(k, v); },
      delete: async (k: string) => { store.delete(k); },
    },
    core: { request: options.coreRequest ?? (async () => null) },
    events: { on: () => ({ dispose() {} }) },
    ui: {
      mount(_slot: string, fn: (el: MiniNode) => () => void) {
        const el = makeMiniNode();
        // 接入 harness 文档树：panel.els 走 document.getElementById，
        // 断言走 document.querySelector，都要求挂载链在 docRoot 下
        const docRoot = (runtime.document as any)?.__docRoot;
        docRoot?.append(el);
        const unmount = () => {
          el.remove();
          fnUnmount?.();
        };
        const fnUnmount = fn(el);
        return { dispose: unmount };
      },
    },
    onDispose(fn: () => void) { disposers.push(fn); },
    activeSessionId: options.activeSessionId ?? (() => ""),
  };
}

export function activateMonitorPlugin(runtime: Record<string, any>) {
  return async (ctx: Record<string, any>) => {
    const mod = await import(runtime.__monitorModuleUrl as string);
    return mod.activate(ctx);
  };
}
