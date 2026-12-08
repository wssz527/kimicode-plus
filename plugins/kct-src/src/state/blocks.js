import { translationSignature, messageOf } from "./settings.js";
import { resolveTarget } from "../model/language.js";
import { translationPieces, preserveFencedCode, codeMatches } from "../model/segments.js";
import { STREAM_DEBOUNCE_MS, STREAM_MAX_WAIT_MS, stableStreamSource, hasSafePrefixBoundary } from "../model/stream.js";
import { customEndpoint, errorBrief, describeDestination } from "../services/providers.js";

export function createBlockScheduler(engine, { translationBody, readSource, render, setView }) {
  function monotonicNow() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

  function clearTimer(state) {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = 0;
    }
    state.timerDue = 0;
    state.timerForce = false;
  }

  function armTimer(state, delayMs, force) {
    const due = monotonicNow() + delayMs;
    if (state.timer) {
      if (state.timerDue <= due) {
        if (force) state.timerForce = true;
        return;
      }
      clearTimer(state);
    }
    state.timerDue = due;
    state.timerForce = Boolean(force);
    state.timer = window.setTimeout(() => {
      const runForce = state.timerForce;
      state.timer = 0;
      state.timerDue = 0;
      state.timerForce = false;
      void maybeRun(state, runForce);
    }, delayMs);
  }

  function scheduleStreamWait(state, fullSource, currentSource, signature, force) {
    if (!state.info.streaming || !state.info.open || !state.block.isConnected) return;
    if (state.enhanced) return;
    const waitedSource = stableStreamSource(fullSource, true);
    if (waitedSource.length <= currentSource.length || !waitedSource.trim()) return;
    if (waitedSource === state.source && state.rendered) return;
    if (!force && state.failedSource && waitedSource === state.failedSource && signature === state.failedSignature) {
      return;
    }
    const elapsed = state.streamSince > 0 ? Date.now() - state.streamSince : 0;
    const remaining = Math.max(20, STREAM_MAX_WAIT_MS - elapsed);
    armTimer(state, remaining, false);
  }

  function schedule(state, force) {
    if (!state.info.open) {
      cancel(state);
      return;
    }
    // 流式输出期间按固定间隔重试，避免每个 token 都发一次请求。
    if (state.info.streaming) {
      if (force) {
        clearTimer(state);
        void maybeRun(state, true);
        return;
      }
      if (!state.streamSince) state.streamSince = Date.now();
      armTimer(state, STREAM_DEBOUNCE_MS, false);
      return;
    }
    state.streamSince = 0;
    clearTimer(state);
    void maybeRun(state, force);
  }

  function cancel(state) {
    state.generation += 1;
    state.running = false;
    clearTimer(state);
    state.streamSince = 0;
  }

  function requestTranslation(state) {
    state.failedSource = "";
    state.failedSignature = "";
    state.cacheCleared = false;
    state.requested = true;
    schedule(state, true);
  }

  function resetTranslation(state) {
    cancel(state);
    state.source = "";
    state.cacheCleared = false;
    state.done = false;
    state.rendered = false;
    state.skipped = false;
    state.translatedSource = "";
    state.translatedPrefix = "";
    state.completedSource = "";
    state.completedPrefix = "";
    state.failedSource = "";
    state.failedSignature = "";
  }

  async function maybeRun(state, force) {
    if (!state.block.isConnected || !state.info.open) return;
    state.bar.hidden = false;

    // 宿主可能替换正文节点（虚拟列表），此时旧译文与旧状态全部作废。
    const body = translationBody(state.block, state.enhanced);
    if (!body) return;
    if (body !== state.body) {
      resetTranslation(state);
      state.body = body;
      setView(state, "original");
    }
    if (!state.bar.isConnected) {
      const head = state.enhanced ? state.block.querySelector("summary") : state.block.querySelector("button.think-head");
      if (head) head.after(state.bar);
      else state.block.prepend(state.bar);
    }

    const source = readSource(state);
    if (state.cacheCleared && source === state.source && !force) return;
    state.cacheCleared = false;
    if (state.skipped && source !== state.source) {
      state.skipped = false;
      state.done = false;
      setView(state, "original");
    }
    if (state.rendered && source.startsWith(state.translatedSource)) {
      // 流式追加：把新增的原文接在已翻译前缀之后，用户看到的是连贯内容。
      render(state, state.translatedPrefix + source.slice(state.translatedSource.length));
    } else if (state.rendered) {
      state.rendered = false;
      state.translatedSource = "";
      state.translatedPrefix = "";
      state.completedSource = "";
      state.completedPrefix = "";
      setView(state, "original");
    }
    if (source !== state.source && state.done) {
      state.done = false;
      state.rendered = false;
      setView(state, "original");
      if (state.enhanced && state.requested) state.requested = false;
    } else if (state.done) {
      if (!state.skipped && !state.body.querySelector(".ekdp-kct-translated")) state.done = false;
      setView(state, state.view);
    }

    const settings = engine.settings;
    if (!state.running && state.info.open && ((!state.enhanced && settings.autoTranslate) || state.requested || force)) {
      if (!source.trim()) {
        setStatus(state, "ok", "暂无可翻译的思考文本");
        return;
      }
      if (source === state.source && state.done) return;
      if (settings.provider === "custom" && !customEndpoint(settings)) {
        const raw = String(settings.customEndpoint || "").trim();
        setStatus(
          state,
          "error",
          raw ? "端点地址无效" : "请先设置自定义端点",
          raw
            ? "远程端点必须使用 HTTPS；本机地址可用 http://127.0.0.1、http://[::1] 或 http://localhost。"
            : "展开思考块工具栏的“设置”，填写自定义服务地址。",
        );
        return;
      }
      await run(state, force);
    }
  }

  async function run(state, force = false) {
    if (state.running) return;
    if (state.enhanced && state.info.streaming) {
      setStatus(state, "loading", "等待思考完成");
      state.running = false;
      state.generation += 1;
      return;
    }
    const fullSource = readSource(state);
    const settings = engine.settings;
    const lang = resolveTarget(settings);
    const signature = translationSignature(settings);
    let source = fullSource;
    let waited = false;
    if (state.info.streaming) {
      if (!state.streamSince) state.streamSince = Date.now();
      waited = Date.now() - state.streamSince >= STREAM_MAX_WAIT_MS;
      source = stableStreamSource(fullSource, waited);
      if (!source.trim()) {
        if (!waited) scheduleStreamWait(state, fullSource, source, signature, force);
        return;
      }
    }
    if (force) {
      state.failedSource = "";
      state.failedSignature = "";
    } else if (state.failedSource) {
      if (source === state.failedSource && signature === state.failedSignature) {
        if (state.info.streaming && !waited) scheduleStreamWait(state, fullSource, source, signature, false);
        return;
      }
      state.failedSource = "";
      state.failedSignature = "";
    }
    if (translationPieces(fullSource, lang).every(piece => piece.skip)) {
      render(state, fullSource);
      if (state.info.streaming && fullSource !== state.source) {
        state.streamSince = Date.now();
      }
      state.source = fullSource;
      state.signature = signature;
      state.done = !state.info.streaming;
      state.failedSource = "";
      state.failedSignature = "";
      setStatus(state, "ok", "已是目标语言或只有需保留的内容");
      return;
    }
    if (source === state.source && state.rendered) {
      if (!state.info.streaming) {
        state.done = true;
        // 流式期间的收尾分支：全部内容已译出但状态还停在「后续内容待翻译」，
        // 这里必须一并清掉。
        setStatus(state, "ok", "");
      } else if (!waited) {
        scheduleStreamWait(state, fullSource, source, signature, force);
      }
      return;
    }

    const baseSource = state.completedSource;
    const baseTranslated = state.completedPrefix;
    const incremental =
      Boolean(baseSource) &&
      state.signature === signature &&
      hasSafePrefixBoundary(baseSource, source);
    const delta = incremental ? source.slice(baseSource.length) : source;
    if (incremental && translationPieces(delta, lang).every(piece => piece.skip)) {
      const combined = preserveFencedCode(source, baseTranslated + delta);
      state.translatedPrefix = combined;
      state.translatedSource = source;
      state.completedPrefix = combined;
      state.completedSource = source;
      render(state, combined + fullSource.slice(source.length));
      state.done = fullSource === source && !state.info.streaming;
      if (state.info.streaming && source !== state.source) state.streamSince = Date.now();
      state.source = source;
      state.failedSource = "";
      state.failedSignature = "";
      state.signature = signature;
      setStatus(state, state.done ? "ok" : "loading", state.done ? "" : "后续内容待翻译");
      if (state.info.streaming) scheduleStreamWait(state, fullSource, source, signature, false);
      return;
    }

    const generation = ++state.generation;
    const body = state.body;
    const valid = () =>
      state.generation === generation &&
      state.block.isConnected &&
      body.isConnected &&
      state.info.open &&
      readSource(state).startsWith(source);

    state.running = true;
    const destination = describeDestination(settings);
    setStatus(state, "loading", "翻译中…", destination);

    try {
      const translated = await engine.translate(delta, lang, (text, done, total) => {
        if (!valid()) return;
        const text2 = readSource(state);
        if (!text2.startsWith(source)) return;
        const combined = incremental ? preserveFencedCode(source, baseTranslated + text) : text;
        state.translatedPrefix = combined;
        state.translatedSource = source;
        render(state, combined + text2.slice(source.length), { allowSkip: false });
        setStatus(state, "loading", `翻译中 ${done}/${total}`, destination);
      }, valid);
      if (!valid()) return;
      const nowSource = readSource(state);
      if (!nowSource.startsWith(source)) return;
      const finalTranslated = incremental ? baseTranslated + translated : translated;
      if (!codeMatches(source, finalTranslated)) throw new Error("译文的代码校验失败，相关原文已保留。");
      state.translatedPrefix = finalTranslated;
      state.translatedSource = source;
      state.completedPrefix = finalTranslated;
      state.completedSource = source;
      render(state, finalTranslated + nowSource.slice(source.length));
      state.done = nowSource === source && !state.info.streaming;
      if (state.info.streaming && source !== state.source) state.streamSince = Date.now();
      state.source = source;
      state.failedSource = "";
      state.failedSignature = "";
      state.signature = signature;
      setStatus(state, state.done ? "ok" : "loading", state.done ? "" : "后续内容待翻译");
    } catch (error) {
      if (!valid()) return;
      state.failedSource = source;
      state.failedSignature = signature;
      if (state.skipped) {
        state.skipped = false;
        setView(state, state.rendered ? state.view : "original");
      }
      const brief = errorBrief(error);
      state.openCredentialSettings = /凭据|密钥/.test(brief);
      const guidance = state.openCredentialSettings ? "打开设置检查密钥或解锁凭据库。"
        : Number(error?.status) === 429 ? "请等待服务限流解除后重试。" : "点击重试，原文可随时查看。";
      setStatus(state, "error", `${state.openCredentialSettings ? "检查设置" : "重试"} · ${brief}`, `${messageOf(error)} ${guidance}`);
    } finally {
      if (state.generation === generation) {
        state.running = false;
        const currentFull = readSource(state);
        // valid() 为假除了折叠与断开，还可能是原文被整体替换：这时必须重新调
        // 度，否则新原文永远得不到翻译，状态也停在「翻译中…」。schedule 会经
        // maybeRun 按当前状态重新判断，块已折叠或已断开时它自己会退出。
        if (!valid() || currentFull !== fullSource) {
          schedule(state, false);
        } else if (state.info.streaming && state.block.isConnected && state.info.open) {
          const unlocked = stableStreamSource(currentFull, true);
          if (
            unlocked.length > source.length &&
            !(state.failedSource && state.failedSignature === signature && unlocked === state.failedSource)
          ) {
            scheduleStreamWait(state, currentFull, source, signature, false);
          }
        }
      }
    }
  }
  function setStatus(state, kind, text, title) {
    state.status.dataset.state = kind;
    state.status.textContent = text;
    state.status.title = title ?? "";
    state.status.disabled = kind !== "error";
    if (state.destination) {
      state.destination.textContent = kind === "loading" && title ? title : "";
      state.destination.hidden = !state.destination.textContent;
    }
  }

  function invalidateCachedTranslation(state) {
    const source = readSource(state);
    resetTranslation(state);
    state.source = source;
    state.cacheCleared = true;
    state.requested = false;
    state.preferOriginal = false;
    state.body.querySelector(".ekdp-kct-translated")?.remove();
    setView(state, "original");
    setStatus(state, "ok", "");
  }

  return { schedule, cancel, requestTranslation, resetTranslation, setStatus, invalidateCachedTranslation };
}
