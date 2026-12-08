import { createEngine } from "../services/engine.js";
import { translationSignature } from "../state/settings.js";
import { KCT_DISPOSE_KEY, createThinkingScheduler, decorateThinking, injectStyles, removeStyles, setView } from "../ui/thinking-block.js";
import { createSettingsPopover } from "../ui/popover.js";

export async function activate(ctx) {
  const engine = await createEngine(ctx);
  injectStyles(document);
  ctx.onDispose(() => removeStyles(document));
  const blocks = new Set();
  const popover = createSettingsPopover(ctx, engine, blocks);

  async function reload(source) {
    await engine.loadSettings();
    // 每块记录它是用哪一组设置翻出来的；与当前设置不同的块才作废译文。仅切换
    // 自动翻译或凭据开关时签名不变，已经显示的译文仍然有效，清空它只会让用户
    // 失去正在读的内容。
    const signature = translationSignature(engine.settings);
    for (const state of blocks) {
      if (state.signature !== signature) {
        // 与独立版的 resetAll 一致：旧译文属于旧设置，必须作废并按新设置重新
        // 调度；否则 done 标记会让 maybeRun 直接跳过，切换语言或服务看起来
        // 毫无效果。state.requested 保留，用户手动发起过的块会继续重译。
        resetTranslation(state);
        state.preferOriginal = false;
        state.body.querySelector(".ekdp-kct-translated")?.remove();
        setView(state, "original");
        setStatus(state, "ok", "");
      }
      schedule(state, false);
    }
    // 内联浮层已经持有最新值；它自己的保存不应重建正在操作的控件。
    if (source !== "inline") popover.refresh();
  }

  function onSettingsChanged(event) {
    void reload(event?.detail?.source);
  }
  function onCacheCleared(event) {
    if (event?.detail && Object.hasOwn(event.detail, "clear")) {
      event.detail.clear ??= engine.clearCache();
      for (const state of blocks) scheduler.invalidateCachedTranslation(state);
    } else {
      engine.clearMemoryCache();
      for (const state of blocks) {
        if (!state.running) scheduler.invalidateCachedTranslation(state);
      }
    }
    if (event?.detail?.source !== "inline") popover.refresh();
  }
  window.addEventListener("ekdp-kct:settings", onSettingsChanged);
  window.addEventListener("ekdp-kct:cache", onCacheCleared);
  const scheduler = createThinkingScheduler(engine);
  const { resetTranslation, setStatus, schedule } = scheduler;
  const decoration = decorateThinking(ctx, engine, blocks, popover, scheduler);
  ctx.onDispose(() => {
    window.removeEventListener("ekdp-kct:settings", onSettingsChanged);
    window.removeEventListener("ekdp-kct:cache", onCacheCleared);
    popover.dispose();
    decoration.dispose();
    for (const state of blocks) state.block[KCT_DISPOSE_KEY]?.();
    engine.dispose();
  });

  ctx.log("info", "思考内容翻译已启用");
  return { status: "active" };
}

export { removeStyles };
