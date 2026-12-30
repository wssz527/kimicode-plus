const REFRESH_MS = 60_000;
const TURNS_LIMIT = 120;

function num(value) {
  if (value == null || value === "" || typeof value === "boolean") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** cache.turns 的一行 -> 上游 turn.step.completed 的 payload。
 *  只带计数与模型名：这一层是「用量事件」，不是会话正文。 */
function stepEvent(step, sessionId, seq) {
  const output = num(step?.output) || 0;
  // 旧版 cache.turns 只提供 decodeMs，缺测时为 -1。
  const streamMS = num(step?.streamMs) ?? num(step?.llmStreamDurationMs);
  const decodeMS = num(step?.decodeMs);
  const durationMS = streamMS != null && streamMS > 0 ? streamMS : (decodeMS != null && decodeMS > 0 ? decodeMS : null);
  const firstTokenMS = num(step?.firstTokenMs) ?? num(step?.llmFirstTokenLatencyMs);
  const llmTiming = {};
  if (durationMS != null) llmTiming.llmStreamDurationMs = durationMS;
  if (decodeMS != null && decodeMS > 0) llmTiming.llmServerDecodeMs = decodeMS;
  if (firstTokenMS != null && firstTokenMS >= 0) llmTiming.llmFirstTokenLatencyMs = firstTokenMS;
  return {
    v: 1,
    type: "event",
    sessionId,
    event: {
      type: "turn.step.completed",
      session_id: sessionId,
      agent_id: step?.agent || "main",
      seq,
      // cache.turns 读取的是已落盘的历史 step 快照，标成重放只补本会话计数与折线，
      // 不会触发 bridge 把空闲面板切进「思考中」，也不重复累加到 kcm.daily.v2。
      kcmReplay: true,
      kcmSkipDaily: true,
      payload: {
        stepId: step?.stepId || "",
        turnId: step?.turnId || "",
        model: step?.model || "",
        usage: {
          inputOther: num(step?.inputOther) || 0,
          inputCacheRead: num(step?.inputCacheRead) || 0,
          inputCacheCreation: num(step?.inputCacheCreation) || 0,
          output
        },
        llmTiming: Object.keys(llmTiming).length ? llmTiming : undefined
      }
    }
  };
}

function bucketFromTotals(totals) {
  return {
    input: (num(totals.inputOther) || 0) + (num(totals.inputCacheRead) || 0) + (num(totals.inputCacheCreation) || 0),
    output: num(totals.output) || 0,
    cacheRead: num(totals.inputCacheRead) || 0
  };
}

/** cache.history 的分桶 -> usageDaily 的 daily/hourly。
 *  键要与 metrics.usageHourKey / usageDayKey 同形（本地时间），图表才认得。 */
export function bucketsFromHistory(history, legacyUTC = false) {
  const daily = {};
  const hourly = {};
  const unit = history?.unit === "hour" ? "hour" : "day";
  const points = Array.isArray(history?.points) ? history.points : [];
  const addBucket = (current, bucket) => {
    current.input += bucket.input;
    current.output += bucket.output;
    current.cacheRead += bucket.cacheRead;
    if (bucket.sub) {
      const sub = current.sub || (current.sub = { input: 0, output: 0, cacheRead: 0 });
      sub.input += bucket.sub.input;
      sub.output += bucket.sub.output;
      sub.cacheRead += bucket.sub.cacheRead;
    }
  };
  const accumulate = (target, key, bucket) => {
    const current = target[key] || { input: 0, output: 0, cacheRead: 0 };
    addBucket(current, bucket);
    target[key] = current;
  };
  for (const point of points) {
    const totals = point?.totals;
    if (!totals) continue;
    // 桶口径与 metrics.addUsageToBucket 一致：input 记全部输入
    const bucket = bucketFromTotals(totals);
    if (point.sub) bucket.sub = bucketFromTotals(point.sub);
    const keys = historyBucketKeys(point.bucket, unit, legacyUTC);
    if (!keys) continue;
    const { day, hour } = keys;
    accumulate(daily, day, bucket);
    if (unit === "hour") accumulate(hourly, hour, bucket);
  }
  return { daily, hourly };
}

const pad = (value) => String(value).padStart(2, "0");
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

function historyBucketKeys(bucket, unit, legacyUTC) {
  if (typeof bucket !== "string") return null;
  const local = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)?$/.exec(bucket);
  if (local && (unit === "hour") === Boolean(local[2])) {
    const calendar = new Date(`${local[1]}T00:00:00Z`);
    if (Number.isNaN(+calendar) || calendar.toISOString().slice(0, 10) !== local[1] || Number(local[2]) > 23) return null;
    if (unit !== "hour" || !legacyUTC) return { day: local[1], hour: `${local[1]}T${local[2]}` };
    bucket += "Z";
  }
  if (unit !== "hour" || !/(?:Z|[+-]\d{2}:?\d{2})$/.test(bucket)) return null;
  const date = new Date(bucket);
  if (Number.isNaN(+date)) return null;
  const day = dayKey(date);
  return { day, hour: `${day}T${pad(date.getHours())}` };
}

function currencySymbol(unit) {
  const code = String(unit || "").trim().toUpperCase();
  if (code === "CNY" || code === "RMB" || code === "CENTS") return "¥";
  if (code === "USD") return "$";
  if (code === "EUR") return "€";
  if (code === "GBP") return "£";
  return unit || "¥";
}

function partAmount(parts, labels) {
  for (const part of Array.isArray(parts) ? parts : []) {
    if (labels.includes(part?.label) && num(part?.amount) != null) return num(part.amount);
  }
  return 0;
}

function resetTimestampMs(value) {
  const parsedNum = num(value);
  if (parsedNum != null) {
    if (parsedNum >= 1e9 && parsedNum < 1e11) return Math.round(parsedNum * 1000);
    if (parsedNum >= 1e11) return Math.round(parsedNum);
    return 0;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function externalFromBalances(state) {
  const providers = [];
  const unsupported = [];
  for (const card of Array.isArray(state?.cards) ? state.cards : []) {
    if (!card?.providerId) continue;
    if (card.status === "unsupported" || card?.status === "not_configured") {
      const reason = card.status === "not_configured"
        ? "未配置 API Key"
        : (Array.isArray(card?.notes) ? card.notes[0] || "" : "") || card?.errorReason || "";
      unsupported.push({
        id: card.providerId,
        name: card.providerName,
        reason
      });
      continue;
    }
    const records = Array.isArray(card?.records) ? card.records : [];
    const error = card.errorReason || card.staleReason
      || (["stale", "error", "not_read"].includes(card.status) ? "余额尚未更新" : "");
    const windows = records
      .filter((record) => (record?.kind === "coding_plan" || record?.kind === "windows") && num(record.used) != null && num(record.limit) > 0)
      .map((record) => ({
        label: record.windowLabel || "",
        pct: Math.min(100, Math.max(0, (num(record.used) / num(record.limit)) * 100)),
        resetAt: resetTimestampMs(record.resetAt) || ""
      }));
    const balance = records.find((record) => (record?.kind === "api_balance" || record?.kind === "balance") && num(record.remaining) != null);
    const cents = balance?.unit === "cents";
    const currency = balance ? currencySymbol(balance.unit) : "";
    const amount = balance ? num(balance.remaining) : null;
    const observedMs = Date.parse(card?.lastSuccessfulAt || card?.observedAt || "");
    providers.push({
      id: card.providerId,
      name: card.providerName,
      // 上游按 key 尾号区分同供应商多账户；这里是密钥散列后的尾号，不是密钥本身
      keyTail: card.accountTag || "",
      kind: balance ? "balance" : "plan",
      total: amount == null ? 0 : (cents ? amount / 100 : amount),
      granted: partAmount(card?.parts, ["赠金", "代金券"]),
      paid: partAmount(card?.parts, ["充值", "现金"]),
      currency,
      windows,
      plan: card.plan || "",
      consoleUrl: card.consoleUrl || card.officialPage || "",
      error,
      fetchedAt: Number.isFinite(observedMs) && observedMs > 0 ? observedMs : 0
    });
  }
  return { providers, unsupported };
}

/** quota.balances 的 Kimi Code 订阅 -> 上游 quota 消息。
 *  窗口缺一个就只发一个：上游按 limit5h / limit7d 分别判断。 */
function quotaFromBalances(state) {
  const code = state?.kimiCode;
  const quota = {};
  for (const window of Array.isArray(code?.windows) ? code.windows : []) {
    const ratio = num(window?.usedRatio);
    if (ratio == null) continue;
    const entry = { usedRatio: Math.min(1, Math.max(0, ratio)), resetAt: window?.resetAt || "" };
    const key = String(window?.key || "").toLowerCase();
    if (key.includes("5h") || key.includes("five")) quota.limit5h = entry;
    else if (key.includes("week") || key.includes("7d")) quota.limit7d = entry;
    else if (key.includes("month")) quota[monthWindowEntry(key)] = entry;
  }
  const wallet = code?.wallet;
  let walletFetchedAt = "";
  if (wallet && (num(wallet.balanceCents) != null || typeof wallet.monthlyChargeLimitEnabled === "boolean" || num(wallet.monthlyChargeLimitCents) != null)) {
    const entry = {
      balanceCents: num(wallet.balanceCents) ?? 0,
      totalCents: num(wallet.totalCents),
      currency: wallet.currency || "CNY",
    };
    if (num(wallet.monthlyChargeLimitCents) != null) entry.monthlyChargeLimitCents = num(wallet.monthlyChargeLimitCents);
    if (num(wallet.monthlyUsedCents) != null) entry.monthlyUsedCents = num(wallet.monthlyUsedCents);
    if (typeof wallet.monthlyChargeLimitEnabled === "boolean") entry.monthlyChargeLimitEnabled = wallet.monthlyChargeLimitEnabled;
    quota.wallet = entry;
    walletFetchedAt = code?.observedAt || "";
  }
  return { quota, walletFetchedAt };
}

/** 上游 monthlyQuota 读 monthTotal ?? monthCode：总额与 Kimi Code 子额度是两个
 *  窗口（核心顺序给出 limit_month_total、limit_month_code），按键名精确分流，
 *  否则后到的子额度会覆盖先到的总额。 */
function monthWindowEntry(key) {
  const lower = String(key || "").toLowerCase();
  return lower.includes("code") ? "monthCode" : "monthTotal";
}

function summaryWindows(summary) {
  const windows = {};
  if (!["AVAILABLE", "EXHAUSTED"].includes(summary.quota?.state)) return windows;
  for (const [key, window] of Object.entries(summary.quota?.value?.quota?.usages || {})) {
    const ratio = num(window?.usedRatio);
    if (ratio == null) continue;
    const name = key.toLowerCase();
    const target = name.includes("5h") || name.includes("five") ? "limit5h"
      : name.includes("week") || name.includes("7d") ? "limit7d"
      : name.includes("month") ? monthWindowEntry(name) : key;
    windows[target] = { usedRatio: Math.min(1, Math.max(0, ratio)), resetAt: window.resetAt || "" };
  }
  return windows;
}

const DEFAULT_SESSION = "panel";
const SESSION_LIMIT = 30;
const ACTIVITY_LIMIT = 500;
const isTurnEnd = (type) => type === "turn.ended" || type === "turn.completed";

// The raw entry is also consumed directly by the legacy desktop fixtures.
export function startDatasource(ctx, push, getSessionId, shouldPollBalance = () => true) {
  let disposed = false;
  let paused = false;
  let timer;
  let followUp = [];
  let localJob;
  let balanceJob;
  let pendingLocal = false;
  let account = "";
  let generation = 0;
  let currentSession = DEFAULT_SESSION;
  let sequence = 0;
  let summaryQuota = {};
  let balanceQuota = {};
  let walletFetchedAt;
  let statusObservedAt = "";
  let dailyHistory = {};
  let unsubscribe;
  const sessions = new Map();
  const signatures = new Map();
  const send = (type, value = {}) => push({ v: 1, type, ...value });
  const running = () => !disposed && !paused;

  function changed(key, value) {
    const signature = JSON.stringify(value);
    if (signatures.get(key) === signature) return false;
    signatures.set(key, signature);
    return true;
  }

  function session(id) {
    const key = JSON.stringify([account, generation, id]);
    const state = sessions.get(key) || { events: [], busy: undefined, updatedAt: "", steps: new Set() };
    sessions.delete(key);
    sessions.set(key, state);
    if (sessions.size > SESSION_LIMIT) sessions.delete(sessions.keys().next().value);
    return state;
  }

  function forward(event, id, { replay = false } = {}) {
    const nextEvent = replay
      ? { ...event, session_id: id, seq: ++sequence, kcmReplay: true }
      : { ...event, session_id: id, seq: ++sequence };
    send("event", { sessionId: id, event: nextEvent });
  }

  function flush(id, state, { replay = false } = {}) {
    if (!running()) return;
    const ended = state.busy === false && state.events.some((event) => isTurnEnd(event.type));
    for (const event of state.events) forward(event, id, { replay });
    state.events.length = 0;
    if (ended) forward({ type: "event.session.work_changed", payload: { busy: false, force: true } }, id);
  }

  function focus(id) {
    if (id === currentSession) return;
    currentSession = id;
    const state = session(id);
    state.steps.clear();
    send("session", { sid: id, snapshot: { busy: state.busy, updatedAt: state.updatedAt } });
    flush(id, state, { replay: true });
  }

  function pushSteps(steps, id) {
    const state = session(id);
    for (const step of steps) {
      if (!step?.stepId) continue;
      const key = JSON.stringify([step.agent || "main", step.stepId]);
      if (state.steps.has(key)) continue;
      state.steps.add(key);
      if (state.steps.size > ACTIVITY_LIMIT) state.steps.delete(state.steps.values().next().value);
      push(stepEvent(step, id, ++sequence));
    }
  }

  async function request(job, action, params) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    job.signal.addEventListener("abort", cancel, { once: true });
    const deadline = setTimeout(cancel, action === "quota.balances" ? 30_000 : 12_000);
    const cancelled = new Promise((resolve) => controller.signal.addEventListener("abort", () => resolve(null), { once: true }));
    try {
      return await Promise.race([ctx.core.request(action, params, { signal: controller.signal }), cancelled]);
    } catch (error) {
      if (!job.signal.aborted) ctx.log("warn", `${action} 读取失败：${error?.message || error}`);
      return null;
    } finally {
      clearTimeout(deadline);
      job.signal.removeEventListener("abort", cancel);
    }
  }

  function publishQuota({ clearWindows = false } = {}) {
    const quota = { ...summaryQuota, ...balanceQuota };
    const snapshot = clearWindows ? { quota, walletFetchedAt, clearWindows: true } : { quota, walletFetchedAt };
    if ((clearWindows || Object.keys(quota).length) && changed("quota", snapshot)) send("quota", snapshot);
  }

  function publishHistory(hours, days) {
    // Older cache.history responses used UTC hours without a suffix.
    const h24 = hours ? bucketsFromHistory(hours, hours.range === "24h" && !hours.timeBasis) : null;
    const msg = {};
    if (days) dailyHistory = bucketsFromHistory(days).daily;
    if (days || h24) {
      const today = dayKey(new Date());
      const current = h24?.daily[today];
      const daily = current ? { ...dailyHistory, [today]: current } : dailyHistory;
      if (changed("history.daily", daily)) Object.assign(msg, { daily, authoritative: true });
    }
    if (h24 && changed("history.hourly", h24.hourly)) msg.hourly = h24.hourly;
    if (Object.keys(msg).length) send("usageDaily", { ...msg, connected: true });
  }

  function schedule() {
    clearTimeout(timer);
    if (running()) timer = setTimeout(() => refresh(), REFRESH_MS);
  }

  function refreshLocal() {
    if (!running()) return Promise.resolve(null);
    if (localJob) return localJob.promise;
    clearTimeout(timer);
    const job = new AbortController();
    localJob = job;
    const id = currentSession;
    const hasSession = id !== DEFAULT_SESSION;
    job.promise = Promise.all([
      request(job, "cache.summary"),
      request(job, "cache.history", { range: "24h" }),
      request(job, "cache.history", { range: "30d" }),
      hasSession ? request(job, "cache.turns", { id, limit: TURNS_LIMIT }) : null
    ]).then(([summary, hours, days, turns]) => {
      if (job.signal.aborted) return null;
      const state = summary?.quota?.state;
      const status = state === "AVAILABLE" ? "available" : state === "EXHAUSTED" ? "exhausted" : "unknown";
      statusObservedAt = summary?.quota?.value?.observedAt || summary?.generatedAt || statusObservedAt;
      const observation = { status, observedAt: statusObservedAt };
      if (changed("status", observation)) send("status", observation);
      let clearSummaryWindows = false;
      if (summary) {
        const windows = summaryWindows(summary);
        const hasUsages = Boolean(summary.quota?.value?.quota?.usages && typeof summary.quota.value.quota.usages === "object");
        const hadSummaryWindows = Object.keys(summaryQuota).length > 0;
        summaryQuota = windows;
        for (const key of Object.keys(windows)) delete balanceQuota[key];
        if (hasUsages) {
          for (const key of ["limit5h", "limit7d", "monthTotal", "monthCode"]) {
            if (!(key in windows)) delete balanceQuota[key];
          }
          clearSummaryWindows = true;
        } else if (hadSummaryWindows && !["AVAILABLE", "EXHAUSTED"].includes(state)) {
          clearSummaryWindows = true;
        }
      }
      publishHistory(hours, days);
      if (Array.isArray(turns)) pushSteps(turns, id);
      publishQuota({ clearWindows: clearSummaryWindows });
      return true;
    }).finally(() => {
      if (localJob !== job) return;
      localJob = undefined;
      if (pendingLocal) {
        pendingLocal = false;
        void refreshLocal();
      } else schedule();
    });
    return job.promise;
  }

  function refreshBalance({ replace = false } = {}) {
    if (!running() || !shouldPollBalance()) return Promise.resolve(null);
    if (balanceJob && !replace) return balanceJob.promise;
    balanceJob?.abort();
    const job = new AbortController();
    balanceJob = job;
    job.promise = request(job, "quota.balances", { refresh: true }).then((balances) => {
      if (job.signal.aborted) return null;
      const cards = balances?.cards;
      const error = balances?.readError || (!balances || (cards != null && !Array.isArray(cards)) ? "供应商余额查询失败" : "");
      if (error) {
        publishQuota();
        return null;
      }
      const next = quotaFromBalances(balances);
      const codeStatus = balances.kimiCode?.status;
      const authoritativeWindows = codeStatus === "not_configured" || Array.isArray(balances.kimiCode?.windows);
      if (!codeStatus || codeStatus === "ok" || codeStatus === "not_configured") {
        if (authoritativeWindows) summaryQuota = {};
        balanceQuota = { ...next.quota, wallet: next.quota.wallet ?? null };
        walletFetchedAt = next.walletFetchedAt || undefined;
      } else if (next.quota.wallet) {
        balanceQuota = { ...balanceQuota, ...next.quota };
        walletFetchedAt = next.walletFetchedAt || walletFetchedAt;
      }
      publishQuota({ clearWindows: authoritativeWindows });
      const external = externalFromBalances(balances);
      if (changed("external", external)) send("external", external);
      return true;
    }).finally(() => {
      if (balanceJob === job) balanceJob = undefined;
    });
    return job.promise;
  }

  function refresh() {
    return Promise.all([refreshLocal(), refreshBalance()]);
  }

  function abortLocal() {
    localJob?.abort();
    localJob = undefined;
    pendingLocal = false;
  }

  function stopRequests() {
    clearTimeout(timer);
    followUp.forEach(clearTimeout);
    followUp = [];
    abortLocal();
    balanceJob?.abort();
    balanceJob = undefined;
  }

  function handleActivity(event) {
    if (disposed || !event || typeof event.type !== "string") return;
    if (event.origin?.kind === "keepalive_probe" || event.payload?.origin?.kind === "keepalive_probe") return;
    const id = event.session_id || currentSession;
    const state = session(id);
    state.updatedAt = event.timestamp || state.updatedAt;
    if (event.type === "turn.started") state.busy = true;
    if (isTurnEnd(event.type)) state.busy = false;
    if (id !== currentSession || !running()) {
      state.events.push(event);
      if (state.events.length > ACTIVITY_LIMIT) state.events.shift();
      return;
    }
    forward(event, id);
    if (!isTurnEnd(event.type)) return;
    if (localJob) pendingLocal = true;
    else void refreshLocal();
    followUp.forEach(clearTimeout);
    followUp = [600, 5_600].map((delay) => setTimeout(() => {
      if (id === currentSession) void refreshLocal();
    }, delay));
  }

  return {
    start() {
      focus(getSessionId() || DEFAULT_SESSION);
      return refresh();
    },
    refreshBalance,
    refresh,
    syncSession(id = getSessionId()) {
      if (disposed || (id || DEFAULT_SESSION) === currentSession) return Promise.resolve(null);
      abortLocal();
      followUp.forEach(clearTimeout);
      followUp = [];
      focus(id || DEFAULT_SESSION);
      return refreshLocal();
    },
    setPaused(next) {
      if (disposed || paused === next) return;
      paused = next;
      if (paused) {
        stopRequests();
      } else {
        const state = session(currentSession);
        flush(currentSession, state, { replay: state.busy === false });
        void refresh();
      }
    },
    syncBalanceDemand() {
      if (shouldPollBalance()) return;
      balanceJob?.abort();
      balanceJob = undefined;
    },
    resetForAccountSwitch(id = "") {
      if (disposed) return Promise.resolve(null);
      if (id && account === id) return Promise.resolve(null);
      stopRequests();
      account = id;
      generation += 1;
      sessions.clear();
      signatures.clear();
      currentSession = DEFAULT_SESSION;
      sequence = 0;
      summaryQuota = {};
      balanceQuota = {};
      walletFetchedAt = undefined;
      statusObservedAt = "";
      dailyHistory = {};
      send("account", { accountId: account, generation });
      focus(getSessionId() || DEFAULT_SESSION);
      return refresh();
    },
    watchActivity() {
      unsubscribe ??= ctx.events.on("activity", handleActivity);
      return unsubscribe;
    },
    dispose() {
      disposed = true;
      stopRequests();
      sessions.clear();
    }
  };
}
