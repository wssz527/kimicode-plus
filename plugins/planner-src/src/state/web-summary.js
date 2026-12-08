import { planOptions } from '../model/plan.js';
import { errorText } from '../services/planner-api.js';

function utf8Bytes(text) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

function clipToUtf8Bytes(text, maxBytes) {
  const raw = String(text || "");
  if (utf8Bytes(raw) <= maxBytes) return { text: raw, truncated: false };
  let low = 0;
  let high = raw.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (utf8Bytes(raw.slice(0, mid)) <= maxBytes) low = mid;
    else high = mid - 1;
  }
  return { text: raw.slice(0, Math.max(0, low)).trimEnd() + "\n…（内容较长，已按归纳输入上限截断）", truncated: true };
}

/**
 * Builds a bounded prompt (under PlannerService's 32000-byte limit) asking the
 * chosen model to distill web conversation content into an actionable plan.
 */
export function buildSummarizePrompt(rawText, meta = {}) {
  const sourceLabel = meta.site ? `（来源站点：${meta.site}）` : "";
  const header = [
    `请将以下从网页端提取的内容${sourceLabel}归纳整理为一份可直接交接给代码会话执行的【结构化规划方案】。`,
    "要求：",
    "1. 剔除寒暄、重复讨论、跑题对话以及残留的网页常驻提示词，只保留与规划和实现直接相关的内容。",
    "2. 保留所有明确的技术选型、文件路径、接口字段、代码片段、边界约束与验收标准，不要编造原文没有提到的需求。",
    "3. 按「目标与范围」「关键方案与决策」「实施步骤」「验证步骤」「待确认项」分段输出。",
    "4. 保留用户原话中的约束；把冲突、缺失信息和推测明确列为待确认项，不能当成既定决策。没有待确认项时注明原文未提出。",
    "",
    "--- 提取原文开始 ---",
  ].join("\n");
  const footer = "\n--- 提取原文结束 ---";
  const budget = 29500 - utf8Bytes(header) - utf8Bytes(footer);
  const body = clipToUtf8Bytes(String(rawText || "").trim(), Math.max(2000, budget));
  return header + "\n" + body.text + footer;
}

/**
 * Runs a temporary read-only `pure` planner thread to distill extracted web
 * content into a clean plan, cleaning up the temporary thread afterwards.
 */
export async function runWebSummarization(apis, { model, text, site = "", onProgress } = {}) {
  const plannerApi = apis?.planner;
  const eventsApi = apis?.events;
  if (!plannerApi || typeof plannerApi.create !== "function" || typeof plannerApi.send !== "function") {
    throw new Error("当前环境未开放规划模型归纳接口，请使用直接提取。");
  }
  const chosenModel = String(model || "").trim();
  if (!chosenModel) {
    throw new Error("尚未选择可用的归纳模型，请先配置模型或使用「直接交接所选」。");
  }
  const cleanedInput = String(text || "").trim();
  if (!cleanedInput) {
    throw new Error("没有可供归纳的内容。");
  }
  const prompt = buildSummarizePrompt(cleanedInput, { site });
  const thread = await plannerApi.create({
    title: "网页规划归纳（临时）",
    model: chosenModel,
    options: planOptions("pure"),
  });
  const { initial = 1_000, max = 12_000, timeout = 180_000 } = apis?.wait || {};
  let sub;
  let sending;
  let stopping;
  let timer;
  let polling = false;
  let sent = false;
  let terminal = false;
  let needsStop = false;
  let delay = initial;
  let eventEpoch = 0;
  let latestRevision = -1;
  let resolveResult;
  let rejectResult;
  const result = new Promise((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  void result.catch(() => {});

  function scheduleRead() {
    clearTimeout(timer);
    if (sent && !polling && !terminal && typeof plannerApi.get === "function") timer = setTimeout(read, delay);
  }

  async function read() {
    if (terminal) return;
    polling = true;
    const epoch = eventEpoch;
    try {
      const snapshot = await plannerApi.get(thread.id);
      if (epoch === eventEpoch) inspect(snapshot, "read");
    } catch {
      // A transient read failure can still be recovered from the event stream.
    } finally {
      polling = false;
      if (epoch === eventEpoch) delay = Math.min(max, delay * 2);
      scheduleRead();
    }
  }

  function finish(error, text) {
    if (terminal) return;
    terminal = true;
    clearTimeout(timer);
    if (error) rejectResult(error);
    else resolveResult(text);
  }

  function inspect(snapshot, origin) {
    if (terminal || snapshot?.id !== thread.id || (snapshot.revision ?? 0) < latestRevision) return;
    if (origin === "event" && !snapshot.messages?.length && snapshot.status === "idle") return;
    latestRevision = snapshot.revision ?? 0;
    if (origin === "event") {
      eventEpoch++;
      delay = initial;
      scheduleRead();
    }
    const messages = snapshot.messages || [];
    let reply = "";
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message?.role === "assistant" && message.text?.trim()) {
        reply = message.text.trim();
        break;
      }
    }
    if (reply) onProgress?.(reply);
    if (snapshot.status === "running") return;
    if (snapshot.status === "quota") {
      needsStop = true;
      finish(new Error(snapshot.error || "模型额度等待中，请直接提取或切换其他模型"));
    } else if (snapshot.status === "error" || snapshot.status === "truncated") {
      finish(new Error(snapshot.error || "模型归纳未完成"));
    } else if (snapshot.status === "stopped") {
      finish(new Error("已取消模型归纳"));
    } else if (snapshot.status === "idle") {
      if (reply) finish(null, reply);
      else finish(new Error(snapshot.error || "模型归纳已结束但没有返回内容，请直接提取或更换模型"));
    }
  }

  function stop() {
    if (!stopping && typeof plannerApi.stop === "function") {
      stopping = Promise.resolve(sending).catch(() => {}).then(() => plannerApi.stop(thread.id));
    }
    return stopping;
  }

  async function cancel() {
    if (!terminal) {
      needsStop = true;
      finish(new Error("已取消模型归纳"));
    }
    if (needsStop) await stop();
  }

  async function cleanup(label, operation) {
    try {
      await operation();
    } catch (error) {
      try { apis.onCleanupError?.(label, error); } catch { /* Cleanup cannot change the result. */ }
    }
  }

  const deadline = setTimeout(() => {
    if (terminal) return;
    needsStop = true;
    finish(new Error("模型归纳超时，请直接提取或稍后重试"));
  }, timeout);
  try {
    sub = eventsApi?.on("planner:" + thread.id, payload => inspect(payload, "event"));
    apis?.onCancelReady?.(cancel);
    if (!terminal) {
      sending = Promise.resolve(plannerApi.send(thread.id, prompt));
      void sending.then(snapshot => {
        sent = true;
        inspect(snapshot, "send");
        scheduleRead();
      }).catch(error => {
        if (terminal) return;
        needsStop = true;
        finish(error);
      });
    }
    return await result;
  } finally {
    clearTimeout(deadline);
    clearTimeout(timer);
    await cleanup("解除归纳订阅", () => sub?.dispose?.());
    if (needsStop) await cleanup("停止临时归纳线程", stop);
    await cleanup("清理临时归纳线程", () => plannerApi.remove?.(thread.id));
  }
}


export function createWebSummary(app) {
  const { ctx, planner, state, mount } = app;
  const { actions } = app;
  async function cancelSummarize() {
    const { renderToolbar, renderPicker, renderPreview, setStatus } = actions;
    if (!state.summarize.busy) return;
    const cancellation = ++state.summarize.seq;
    const cancel = state.summarize.cancel;
    state.summarize.cancel = null;
    state.summarize.busy = false;
    renderToolbar();
    renderPicker();
    renderPreview();
    if (typeof cancel === "function") {
      try {
        await cancel();
      } catch (error) {
        if (!mount.disposed && state.summarize.seq === cancellation) setStatus("无法确认归纳已停止：" + errorText(error), true);
        return;
      }
    }
    if (!mount.disposed && state.summarize.seq === cancellation) setStatus("已取消模型归纳；仍可使用「直接提取 / 直接交接所选」。");
  }

  async function summarizeToPreview(rawText, meta = {}) {
    const { setStatus, loadModels, renderPicker, applyChrome, renderToolbar, renderPreview, openPreview } = actions;
    if (state.summarize.busy || mount.disposed) return;
    const cleaned = String(rawText || "").trim();
    if (!cleaned) {
      setStatus("请先选择或填写要归纳的内容。", true);
      return;
    }
    await loadModels().catch(() => []);
    if (state.summarize.busy || mount.disposed) return;
    const model = state.summarize.model || state.local.model || state.local.models[0]?.id || "";
    if (!model) {
      setStatus("没有可用的归纳模型，请先在模型供应商里配置模型，或直接使用「直接交接所选」。", true);
      if (meta.fallbackToPicker && state.extraction) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
      }
      return;
    }
    state.summarize.model = model;
    const seq = ++state.summarize.seq;
    state.summarize.busy = true;
    state.summarize.cancel = null;
    renderToolbar();
    renderPicker();
    renderPreview();
    setStatus("正在归纳 · " + model + " · 可随时取消");
    try {
      const distilled = await runWebSummarization(
        {
          planner,
          events: ctx.events,
          onCleanupError: (label, error) => ctx.log("warn", label + "失败：" + errorText(error)),
          onCancelReady: fn => {
            if (state.summarize.seq === seq) state.summarize.cancel = fn;
            else void fn().catch(error => ctx.log("warn", "取消模型归纳失败：" + errorText(error)));
          },
        },
        {
          model,
          text: cleaned,
          site: meta.site || "",
          onProgress: partial => {
            if (state.summarize.seq !== seq) return;
            setStatus("正在归纳 · " + model + " · 已生成 " + partial.length + " 字符");
          },
        },
      );
      if (mount.disposed || state.summarize.seq !== seq) return;
      state.summarize.busy = false;
      state.summarize.cancel = null;
      const prefix = meta.site ? `来自 ${meta.site} 的网页规划（经模型归纳）\n\n` : "网页规划（经模型归纳）\n\n";
      const summaryFull = prefix + distilled;
      actions.setDraft("web", summaryFull);
      actions.flushDrafts();
      openPreview(summaryFull, "web", {
        rawText: cleaned,
        summarizedText: summaryFull,
        variant: "summary",
        site: meta.site || "",
        preserveFields: Boolean(meta.preserveFields),
      });
      setStatus("已完成模型归纳，可在下方编辑或随时切回提取原文。");
    } catch (error) {
      if (mount.disposed || state.summarize.seq !== seq) return;
      state.summarize.busy = false;
      state.summarize.cancel = null;
      const msg = errorText(error);
      if (meta.fallbackToPicker && state.extraction) {
        state.pickOpen = true;
        renderPicker();
        applyChrome();
      }
      setStatus("模型归纳未完成：" + msg + "。你仍可直接交接提取原文。", true);
    } finally {
      if (!mount.disposed) {
        renderToolbar();
        renderPicker();
        renderPreview();
      }
    }
  }

  return { cancelSummarize, summarizeToPreview };
}
