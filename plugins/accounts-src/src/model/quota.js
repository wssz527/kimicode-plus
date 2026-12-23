export const AUTO_QUOTA_STALE_MS = 60_000;

// Mirror relayRequestWork's defaults only for cores without relay decisions.
const COLD_START_PERCENT = 0.5;
function fitsDefaultRelay(remaining, current) {
  return remaining + 1e-9 >= 1 + (current ? 0 : COLD_START_PERCENT);
}

const WINDOW_LABELS = {
  limit_5h: "5小时",
  limit_7d: "每周",
  limit_month_total: "月总",
  limit_month_code: "月Code",
};

// Older cores can leave OAuth keys unconverted when merging Code and OAuth usage.
const WINDOW_ALIASES = new Map([
  ["limit5h", "limit_5h"],
  ["limit7d", "limit_7d"],
  ["weekly", "limit_7d"],
  ["monthTotal", "limit_month_total"],
  ["monthCode", "limit_month_code"],
  ["limitMonthTotal", "limit_month_total"],
  ["limitMonthCode", "limit_month_code"],
]);

function monthTotalLabel(hasCode) {
  return hasCode ? WINDOW_LABELS.limit_month_total : "月额度";
}

function windowLabel(key, windows) {
  if (key === "limit_month_total") {
    const code = windows.get("limit_month_code");
    return monthTotalLabel(code && code.status !== "not_applicable");
  }
  return Object.hasOwn(WINDOW_LABELS, key) ? WINDOW_LABELS[key] : windows.get(key)?.label || key;
}

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function windowRemainingPercent(win) {
  if (!win || typeof win !== "object" || win.status !== "known") return null;
  let rem = null;
  if (typeof win.remainingPercent === "number" && Number.isFinite(win.remainingPercent)) {
    rem = win.remainingPercent;
  } else if (typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)) {
    rem = 100 - win.usedPercent;
  } else if (typeof win.usedRatio === "number" && Number.isFinite(win.usedRatio)) {
    rem = 100 - win.usedRatio * 100;
  }
  return Number.isFinite(rem) && rem >= 0 && rem <= 100 ? rem : null;
}

export function normalizeQuotaWindow(usedValue, resetAt) {
  const used = clampPercent(usedValue);
  if (used === null) return null;
  const remaining = Math.max(0, 100 - used);
  const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
  return {
    used,
    remaining,
    tone,
    resetAt: typeof resetAt === "string" && resetAt.trim() ? resetAt.trim() : "",
  };
}

export function quotaDisplayWindows(quota) {
  if (!quota || quota.status === "unknown") return [];
  const { windows } = collectAccountWindows(quota);
  const rows = [];
  for (const key of Object.keys(WINDOW_LABELS)) {
    const win = windows.get(key);
    if (key !== "limit_5h" && (!win || win.status === "not_applicable")) continue;
    const remaining = windowRemainingPercent(win);
    if (key === "limit_7d" && (remaining === null || !weeklyDeclarationValid(quota, windows))) continue;
    rows.push({
      label: windowLabel(key, windows),
      meter: remaining === null ? null : normalizeQuotaWindow(100 - remaining, win.resetAt),
    });
  }
  return rows;
}

export function formatWalletStatusLabel(wallet) {
  if (!wallet || typeof wallet !== "object") return "";
  if (wallet.status === "enabled") {
    if (typeof wallet.balanceCents === "number" && Number.isFinite(wallet.balanceCents)) {
      const currency = wallet.currency || "¥";
      return `按量钱包：已开启（余额 ${currency}${(wallet.balanceCents / 100).toFixed(2)}）`;
    }
    return "按量钱包：已开启";
  }
  if (wallet.status === "unknown") return "按量钱包：状态未知";
  return "";
}

export function formatQuotaSummary(quota) {
  if (!quota || quota.status === "unknown") {
    return quota?.error ? `5小时：未知（${quota.error}）` : "5小时：未知";
  }
  if (quota.status === "auth_rejected") {
    return "令牌已失效，需要重新登录";
  }
  const parts = quotaDisplayWindows(quota).map(({ label, meter }) => meter
    ? `${label} 剩余 ${meter.remaining}%（已用 ${meter.used}%）`
    : `${label}：未知`);
  const walletLabel = formatWalletStatusLabel(quota.wallet);
  if (walletLabel) parts.push(walletLabel);
  return parts.join(" · ");
}

export function formatResetTooltip(label, resetAt) {
  if (!resetAt) return label;
  const parsed = Date.parse(resetAt);
  if (Number.isFinite(parsed)) {
    try {
      const formatted = new Date(parsed).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      return `${label} · 预计 ${formatted} 重置`;
    } catch {
      return `${label} · 重置时间 ${resetAt}`;
    }
  }
  return `${label} · 重置时间 ${resetAt}`;
}

export function formatShortResetTime(resetAt) {
  if (!resetAt) return "";
  const parsed = Date.parse(resetAt);
  if (!Number.isFinite(parsed)) return String(resetAt);
  try {
    return new Date(parsed).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(resetAt);
  }
}

function isFreshTimestamp(value, now) {
  if (typeof value !== "string" || !value.trim()) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed >= now - AUTO_QUOTA_STALE_MS;
}

function isResetValidForNow(resetAt, now) {
  if (resetAt === undefined || resetAt === null) return true;
  if (typeof resetAt !== "string") return false;
  const trimmed = resetAt.trim();
  if (!trimmed) return true;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && now < parsed;
}

function walletAuthorized(wallet, now, allowWallet, checkAge) {
  if (wallet === undefined || wallet === null) return true;
  if (typeof wallet !== "object") return false;
  const status = wallet.status;
  if (!status || status === "unknown") return false;
  if (checkAge && wallet.observedAt && !isFreshTimestamp(wallet.observedAt, now)) return false;
  if (status === "enabled") return Boolean(allowWallet);
  return status === "disabled" || status === "not_applicable";
}

function collectAccountWindows(quota) {
  const readings = Object.entries(quota?.windows || {}).map(([key, win]) => [WINDOW_ALIASES.get(key) || key, win]);
  if (quota?.limitMonthTotal != null) readings.push(["limit_month_total", quota.limitMonthTotal]);
  if (quota?.limitMonthCode != null) readings.push(["limit_month_code", quota.limitMonthCode]);
  if (quota?.limit5hUsed != null && !readings.some(([key]) => key === "limit_5h")) {
    readings.push(["limit_5h", { status: "known", usedPercent: quota.limit5hUsed, resetAt: quota.limit5hReset }]);
  }
  const canUseLegacyWeek = quota?.sevenDayApplicability === undefined || quota.sevenDayApplicability === "known";
  if (canUseLegacyWeek && quota?.limit7dUsed != null && !readings.some(([key]) => key === "limit_7d")) {
    readings.push(["limit_7d", { status: "known", usedPercent: quota.limit7dUsed, resetAt: quota.limit7dReset }]);
  }
  readings.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  // An older core can return both spellings. Display the tighter reading,
  // but check every original reading for expiry and blocking reset times.
  const windows = new Map();
  for (const [key, win] of readings) {
    const previous = windows.get(key);
    if (previous && previous.status !== "not_applicable") {
      if (win?.status === "not_applicable") continue;
      if ((windowRemainingPercent(previous) ?? -1) <= (windowRemainingPercent(win) ?? -1)) continue;
    }
    windows.set(key, win ?? { status: "unknown" });
  }
  return { windows, readings };
}

function weeklyDeclarationValid(quota, windows) {
  // Missing metadata is common on old cores. An explicit declaration still
  // needs matching data and must never turn a failed read into a usable window.
  const status = quota.sevenDayApplicability;
  if (status === undefined) return true;
  if (status === "not_applicable") return !windows.has("limit_7d") || windows.get("limit_7d").status === status;
  return status === "known" && windows.get("limit_7d")?.status === "known";
}

export function relayQuotaFresh(quota, now = Date.now(), options = {}, { windows, readings } = collectAccountWindows(quota)) {
  if (!quota || typeof quota !== "object" || quota.status !== "ok") return false;
  // The core's freshness interval is longer than our refresh interval.
  // A reset can still pass between the core check and rendering the card.
  const checkAge = !options.coreAdmitted;
  if (checkAge && !isFreshTimestamp(quota.checkedAt, now)) return false;
  if (options.account?.userId && quota.principal?.userId && quota.principal.userId.trim() && quota.principal.userId.trim() !== options.account.userId) {
    return false;
  }
  if (!walletAuthorized(quota.wallet, now, options.allowWallet, checkAge)) return false;

  if ((checkAge && windows.get("limit_5h")?.status !== "known") || !weeklyDeclarationValid(quota, windows)) return false;
  let hasKnown = false;
  for (const [, win] of readings) {
    if (!win || typeof win !== "object") return false;
    if (win.status === "not_applicable") continue;
    if (win.status !== "known") return false;
    if (checkAge && win.observedAt && !isFreshTimestamp(win.observedAt, now)) return false;
    if (!isResetValidForNow(win.resetAt, now)) return false;
    if (windowRemainingPercent(win) === null) return false;
    hasKnown = true;
  }
  return hasKnown;
}

export function relayAlternateAccounts(state) {
  return (state?.accounts || []).filter((account) => account.id && !account.current && account.id !== state.currentAccountId
    && account.status === "ready" && account.credentialSaved !== false && account.quota?.status !== "auth_rejected");
}

function longTermPressureBucket(windows) {
  let maxUsed = 0;
  for (const key of ["limit_7d", "limit_month_total", "limit_month_code"]) {
    const rem = windowRemainingPercent(windows.get(key));
    if (rem !== null) maxUsed = Math.max(maxUsed, 100 - rem);
  }
  if (maxUsed >= 90) return 3;
  if (maxUsed >= 75) return 2;
  if (maxUsed >= 50) return 1;
  return 0;
}

export function relayCandidates(state, now = Date.now(), options = {}) {
  const excluded = new Set(Array.isArray(state?.relay?.excludedByEvent) ? state.relay.excludedByEvent : []);
  const coreCandidates = Array.isArray(state?.relay?.candidates) ? new Map(
    state.relay.candidates
      .filter((item) => item && item.accountId)
      .map((item) => [item.accountId, item]),
  ) : null;

  return relayAlternateAccounts(state).flatMap((account) => {
    if (excluded.has(account.id) || !account.quota) return [];
    const coreCand = coreCandidates?.get(account.id);
    // Even an empty core list is authoritative. Only older cores without
    // candidates need a local fallback.
    if (coreCandidates && !coreCand) return [];
    const quotaWindows = collectAccountWindows(account.quota);
    const { windows } = quotaWindows;
    if (!relayQuotaFresh(account.quota, now, { ...options, account, coreAdmitted: Boolean(coreCand) }, quotaWindows)) return [];
    let bottleneckRemaining = Infinity;
    let bottleneckWindow = "";
    let remaining5h = null;
    let remaining7d = null;
    let remainingMonthTotal = null;
    let remainingMonthCode = null;
    let exhausted = false;

    for (const [key, win] of windows) {
      if (win?.status === "not_applicable") continue;
      const rem = windowRemainingPercent(win);
      if (rem === null || rem <= 0 || (!coreCand && !fitsDefaultRelay(rem, false))) {
        exhausted = true;
        break;
      }
      if (key === "limit_5h") remaining5h = rem;
      else if (key === "limit_7d") remaining7d = rem;
      else if (key === "limit_month_total") remainingMonthTotal = rem;
      else if (key === "limit_month_code") remainingMonthCode = rem;

      if (rem < bottleneckRemaining) {
        bottleneckRemaining = rem;
        bottleneckWindow = windowLabel(key, windows);
      }
    }
    if (exhausted || !Number.isFinite(bottleneckRemaining)) return [];

    const newActivePenalty = account.current ? 0 : 1;
    const userPriority = typeof coreCand?.userPriority === "number"
      ? coreCand.userPriority
      : (typeof account.priority === "number" ? account.priority : 0);
    const pressureBucket = typeof coreCand?.longTermPressureBucket === "number"
      ? coreCand.longTermPressureBucket
      : longTermPressureBucket(windows);
    const netExecutableWork = typeof coreCand?.netExecutableWork === "number"
      ? coreCand.netExecutableWork
      : bottleneckRemaining - (account.current ? 0 : COLD_START_PERCENT);

    return [{
      account,
      remaining5h,
      remaining7d,
      remainingMonthTotal,
      remainingMonthCode,
      sevenDayApplicability: account.quota.sevenDayApplicability || windows.get("limit_7d")?.status || "unknown",
      walletStatus: account.quota.wallet?.status || "",
      bottleneckRemaining,
      bottleneckWindow: coreCand?.bottleneckWindow || bottleneckWindow,
      newActivePenalty,
      userPriority,
      longTermPressureBucket: pressureBucket,
      netExecutableWork,
    }];
  }).sort((a, b) => {
    if (a.newActivePenalty !== b.newActivePenalty) return a.newActivePenalty - b.newActivePenalty;
    if (a.userPriority !== b.userPriority) return a.userPriority - b.userPriority;
    if (a.longTermPressureBucket !== b.longTermPressureBucket) return a.longTermPressureBucket - b.longTermPressureBucket;
    if (Math.abs(a.netExecutableWork - b.netExecutableWork) > 1e-6) return b.netExecutableWork - a.netExecutableWork;
    return a.account.id < b.account.id ? -1 : a.account.id > b.account.id ? 1 : 0;
  });
}

export function formatCoreWaitTarget(state, target) {
  const name = target.blockingWindow;
  if (!name) return target;
  const account = state.accounts?.find(item => item.id === target.accountId);
  const { windows } = collectAccountWindows(account?.quota);
  // A cached core hint may still carry the label of a removed placeholder.
  const key = name === "每周窗口" || name === "每周" ? "limit_7d"
    : WINDOW_ALIASES.get(name) || [...windows].find(([, win]) => win.label === name)?.[0] || name;
  if (!Object.hasOwn(WINDOW_LABELS, key)) return target;
  const hideWeek = key === "limit_7d" && (windowRemainingPercent(windows.get(key)) === null || !weeklyDeclarationValid(account.quota, windows));
  return { ...target, blockingWindow: hideWeek ? "" : windowLabel(key, windows) };
}

export function computeRelayWaitTarget(state, now = Date.now(), options = {}) {
  const coreWait = state?.waitTarget || state?.relay?.waitTarget;
  if (coreWait && typeof coreWait === "object") {
    if (coreWait.known === false) return coreWait;
    const ms = Date.parse(coreWait.waitUntil);
    if (coreWait.known && Number.isFinite(ms) && ms > now) return formatCoreWaitTarget(state, coreWait);
    return { available: false, known: false, needsRefresh: true };
  }

  let best = null;
  for (const account of state?.accounts || []) {
    if (!account?.id || account.status !== "ready" || account.credentialSaved === false) continue;
    const quota = account.quota;
    const quotaWindows = collectAccountWindows(quota);
    if (!relayQuotaFresh(quota, now, { ...options, account }, quotaWindows)) continue;
    const { windows, readings } = quotaWindows;
    const current = account.current || account.id === state.currentAccountId;
    let maxResetMs = 0;
    let maxWindow = "";
    let definite = true;
    let hasBlocking = false;

    for (const [key, win] of readings) {
      if (win?.status === "not_applicable") continue;
      const rem = windowRemainingPercent(win);
      if (!fitsDefaultRelay(rem, current)) {
        hasBlocking = true;
        const resetMs = Date.parse(win.resetAt);
        if (!Number.isFinite(resetMs) || resetMs <= now) {
          definite = false;
          break;
        }
        if (resetMs > maxResetMs) {
          maxResetMs = resetMs;
          maxWindow = windowLabel(key, windows);
        }
      }
    }

    if (!definite || !hasBlocking || maxResetMs <= 0) continue;
    if (!best || maxResetMs < best.maxResetMs || (maxResetMs === best.maxResetMs && account.id < best.account.id)) {
      best = { account, maxResetMs, maxWindow };
    }
  }

  if (!best) {
    return {
      available: false,
      known: false,
      reason: "所有账号均不可用且缺少明确的重置时间（或需要重新登录）",
    };
  }
  return {
    available: true,
    known: true,
    accountId: best.account.id,
    userId: best.account.userId || "",
    label: best.account.label || best.account.nickname || best.account.id,
    waitUntil: new Date(best.maxResetMs).toISOString(),
    blockingWindow: best.maxWindow,
    needsRefresh: true,
  };
}

export function relayQuotaLabel(candidate) {
  const percent = (value) => value < 0.1 ? "<0.1%" : `${Number(value.toFixed(1))}%`;
  const parts = [];
  if (typeof candidate.remaining5h === "number") {
    parts.push(`5 小时剩余 ${percent(candidate.remaining5h)}`);
  }
  if (typeof candidate.remaining7d === "number") {
    parts.push(`每周剩余 ${percent(candidate.remaining7d)}`);
  }
  if (typeof candidate.remainingMonthTotal === "number") {
    const label = monthTotalLabel(typeof candidate.remainingMonthCode === "number");
    parts.push(`${label}剩余 ${percent(candidate.remainingMonthTotal)}`);
  }
  if (typeof candidate.remainingMonthCode === "number") {
    parts.push(`月Code剩余 ${percent(candidate.remainingMonthCode)}`);
  }
  if (candidate.walletStatus === "enabled") {
    parts.push("按量钱包已开启");
  }
  return parts.join(" · ");
}
