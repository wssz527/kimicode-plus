import { createCacheStore } from "./cache-store.js";
import { DEFAULTS, SETTINGS_KEY, PROVIDERS } from "../state/settings.js";
import { AUTO, TARGET_LANGUAGES } from "../model/language.js";
import { codeMatches, codeValidationError, preserveFencedCode, translationPieces } from "../model/segments.js";
import { translateBing, translateGoogle, translateCustom } from "./providers.js";

const BATCH_CHARS = 4000;
const CONCURRENCY = 3;
async function createEngine(ctx) {
  const settings = { ...DEFAULTS };
  async function loadSettings() {
    const stored = await ctx.storage.get(SETTINGS_KEY).catch(() => undefined);
    const merged = { ...DEFAULTS, ...(stored && typeof stored === "object" ? stored : {}) };
    if (merged.targetLanguage !== AUTO && !TARGET_LANGUAGES.includes(merged.targetLanguage)) {
      merged.targetLanguage = AUTO;
    }
    if (!PROVIDERS.includes(merged.provider)) merged.provider = "bing";
    settings.targetLanguage = merged.targetLanguage;
    settings.provider = merged.provider;
    settings.autoTranslate = merged.autoTranslate !== false;
    settings.customEndpoint = typeof merged.customEndpoint === "string" ? merged.customEndpoint : "";
    settings.customModel = typeof merged.customModel === "string" ? merged.customModel : "";
    settings.useCredential = merged.useCredential !== false;
    return settings;
  }
  const store = createCacheStore(ctx);
  await loadSettings();
  await store.load().catch(() => {});

  const queue = [];
  let active = 0;
  let cooldownUntil = 0;
  // 在途请求登记表：键由缓存代次、服务、端点/模型、凭据口径、语言与片段摘要组
  // 成，值是可共享的请求槽位。相同内容、相同配置的翻译挂到同一槽位，只发一次
  // 请求；槽位的消费者全部失效后，还没出队的任务会被丢弃，不再发往任何服务。
  const inflight = new Map();

  // 出队与重试前核对：摘掉已失效的消费者，返回是否还有效。
  function slotLive(slot) {
    let live = false;
    for (const isValid of slot.lives) {
      if (isValid()) live = true;
      else slot.lives.delete(isValid);
    }
    return live;
  }

  function settleSlot(slot, text, error) {
    if (slot.done) return;
    slot.done = true;
    slot.text = text;
    slot.error = error;
    if (inflight.get(slot.key) === slot) inflight.delete(slot.key);
    const waiters = slot.waiters;
    slot.waiters = [];
    for (const waiter of waiters) waiter();
  }

  function snapshotSettings() {
    return {
      provider: settings.provider,
      customEndpoint: settings.customEndpoint,
      customModel: settings.customModel,
      useCredential: settings.useCredential,
    };
  }

  function pump() {
    while (active < CONCURRENCY && queue.length) {
      const job = queue.shift();
      if (!job.slots.some(slotLive)) {
        job.cancel();
        continue;
      }
      if (Date.now() < cooldownUntil) {
        queue.unshift(job);
        setTimeout(pump, cooldownUntil - Date.now());
        return;
      }
      for (const slot of job.slots) slot.started = true;
      active += 1;
      void execute(job)
        .catch(error => job.reject(error))
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  }

  async function execute(job) {
    let attempt = 0;
    for (;;) {
      try {
        const results = await callProvider(job);
        job.resolve(results);
        return;
      } catch (error) {
        const status = Number(error?.status) || 0;
        if (status === 429) {
          cooldownUntil = Date.now() + (Number(error.retryAfterMs) || 60000);
        }
        const retryable = status === 429 || status >= 500 || status === 0;
        if (retryable && attempt < 2) {
          attempt += 1;
          await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4)));
          // 退避期间消费者可能已失效（折叠、设置变更、停用）：不再重试。
          if (!job.slots.some(slotLive)) {
            job.cancel();
            return;
          }
          continue;
        }
        job.reject(error);
        return;
      }
    }
  }

  function callProvider(job) {
    const snapshot = job.snapshot;
    if (snapshot.provider === "google") return translateGoogle(ctx, job.texts[0], job.lang);
    if (snapshot.provider === "bing") return translateBing(ctx, job.texts, job.lang);
    return translateCustom(ctx, job.texts, job.lang, snapshot);
  }

  async function translate(source, lang, onProgress, valid) {
    // 设置在进入时定格：缓存键与实际请求必须来自同一组服务信息，排队或重试期
    // 间被改动的设置不能改变已在途任务的去向，也不能让响应串进别的服务的缓存。
    const snapshot = snapshotSettings();
    const generation = store.generation;
    const provider = snapshot.provider;
    const scope = provider === "custom" ? `${snapshot.customEndpoint}\u0000${snapshot.customModel}` : "";
    const prefix = hashKey(`${provider}\u0000${lang}\u0000${scope ? scope + "\u0000" : ""}`);
    const sharePrefix = hashKey(
      `${provider}\u0000${lang}\u0000${provider === "custom" ? `${scope}\u0000${snapshot.useCredential}\u0000` : ""}`,
    );
    const pieces = translationPieces(source, lang);
    const out = pieces.map(piece => piece.text);
    const missing = [];
    let completed = 0;
    let firstError = null;
    const total = pieces.filter(piece => !piece.skip).length;

    for (const [i, piece] of pieces.entries()) {
      if (piece.skip) continue;
      const key = `${prefix}:${hashKey(piece.text)}`;
      const value = store.get(key);
      const hit = typeof value === "string" ? value : await value;
      if (hit && codeMatches(piece.text, hit)) {
        out[i] = hit;
        completed += 1;
        continue;
      }
      missing.push({ index: i, text: piece.text, key });
    }
    if (completed) onProgress(preserveFencedCode(source, out.join("")), completed, total);

    // 已有在途请求且仍在执行（或仍有有效消费者）的片段直接挂靠，不再发请求；
    // 其余片段新建槽位并按服务要求分批。挂靠与新建在此汇合，下面的等待、进度
    // 与缓存逻辑对两者一视同仁。
    for (const item of missing) {
      const shareKey = `${generation}\u0000${sharePrefix}:${hashKey(item.text)}`;
      const existing = inflight.get(shareKey);
      if (existing && (existing.started || slotLive(existing))) {
        existing.lives.add(valid);
        item.slot = existing;
      } else {
        const slot = { key: shareKey, lives: new Set([valid]), waiters: [], started: false, done: false, text: "", error: null };
        inflight.set(shareKey, slot);
        item.slot = slot;
        item.fresh = true;
      }
    }

    let pending = missing.length;
    function applyItem(item, translated) {
      if (!codeMatches(item.text, translated)) {
        settle(item, codeValidationError());
        return false;
      }
      out[item.index] = translated;
      // The user cleared the cache while this request was running: the text is
      // still delivered, but it must not repopulate the cache that was deleted.
      if (generation === store.generation) store.remember(item.key, translated);
      return true;
    }
    function settle(item, error) {
      if (item.settled) return;
      item.settled = true;
      pending = Math.max(0, pending - 1);
      if (error) {
        firstError ??= error;
        return;
      }
      if (!valid()) return;
      // The count is paragraphs, so a batch of eight still reports eight.
      const done = total - pending;
      completed = done;
      onProgress(preserveFencedCode(source, out.join("")), done, total);
    }
    // 槽位由发请求的一方结算；挂靠方与请求方都在这里等到同一个结果。
    const awaited = missing.map(item => new Promise(resolve => {
      item.slot.waiters.push(() => {
        if (item.slot.error) settle(item, item.slot.error);
        else if (applyItem(item, item.slot.text)) {
          settle(item, null);
        }
        resolve();
      });
    }));

    const batches = [];
    if (provider === "google") {
      for (const item of missing) if (item.fresh) batches.push([item]);
    } else {
      let batch = [];
      let chars = 0;
      const numbering = provider === "custom" ? 4 : 0;
      for (const item of missing) {
        if (!item.fresh) continue;
        if (batch.length && (batch.length >= 8 || chars + item.text.length + numbering > BATCH_CHARS)) {
          batches.push(batch);
          batch = [];
          chars = 0;
        }
        batch.push(item);
        chars += item.text.length + numbering;
      }
      if (batch.length) batches.push(batch);
    }

    // A batch is one request, so one failure must not throw away the items that
    // did translate: each item settles on its own and a missing one is retried
    // alone. Only a request that fails outright fails the items it carried.
    const retryAlone = item => {
      queue.push({
        snapshot,
        lang,
        texts: [item.text],
        slots: [item.slot],
        resolve: results => {
          const text = results?.[0];
          if (typeof text === "string" && text.trim()) settleSlot(item.slot, text, null);
          else settleSlot(item.slot, null, new Error("译文为空，请重试"));
        },
        reject: error => settleSlot(item.slot, null, error),
        cancel: () => settleSlot(item.slot, null, new Error("翻译已取消")),
      });
      pump();
    };

    for (const batch of batches) {
      const slots = batch.map(item => item.slot);
      queue.push({
        snapshot,
        lang,
        texts: batch.map(item => item.text),
        slots,
        resolve: results => {
          const failed = [];
          for (const [i, item] of batch.entries()) {
            const translated = results?.[i];
            if (typeof translated === "string" && translated.trim()) settleSlot(slots[i], translated, null);
            else failed.push(item);
          }
          // Batching changes the service's answer shape, not the user's text;
          // retrying one by one keeps the parts that worked.
          for (const item of failed) retryAlone(item);
        },
        reject: error => {
          for (const slot of slots) settleSlot(slot, null, error);
        },
        cancel: () => {
          for (const slot of slots) settleSlot(slot, null, new Error("翻译已取消"));
        },
      });
    }
    pump();

    await Promise.all(awaited);
    if (firstError) throw firstError;
    const final = out.join("");
    if (!codeMatches(source, final)) throw codeValidationError();
    if (valid()) onProgress(final, total, total);
    return final;
  }

  function dispose() {
    // 排队中的任务不会再被处理：槽位结算后所有等待它的 promise 都会结束，调度
    // 方不会挂起；冷却与退避定时器也要清掉，否则插件停用后仍有回调在跑。
    for (const job of queue.splice(0)) job.cancel();
    for (const slot of [...inflight.values()]) settleSlot(slot, null, new Error("翻译已停止"));
    active = 0;
    cooldownUntil = 0;
    store.dispose();
  }

  return { settings, translate, loadSettings, clearCache: store.clear, clearMemoryCache: store.clearMemoryCache, dispose, cacheCount: () => store.count };
}
// 缓存键只需稳定且足够分散，不能依赖 crypto.subtle。
function hashKey(text) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b) ^ (h2 >>> 13);
  }
  return `${text.length.toString(36)}-${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}`;
}

export { createEngine };
