export const AUTO_QUOTA_STALE_MS = 60_000;

const WINDOW_LABELS = {
  limit_5h: "5小时",
  limit_7d: "每周",
  limit_month_total: "月总",
  limit_month_code: "月Code",
};

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function relayQuotaPercent(used) {
  return typeof used === "number" && Number.isFinite(used) && used >= 0 && used <= 100 ? 100 - used : null;
}

export function windowRemainingPercent(win) {
  if (!win || typeof win !== "object" || win.status !== "known") return null;
  let rem = null;
  if (typeof win.remainingPercent === "number" && Number.isFinite(win.remainingPercent)) {
    rem = win.remainingPercent;
  } else if (typeof win.usedPercent === "number" && Number.isFinite(win.usedPercent)) {
    rem = 100 - win.usedPercent;
  } else if (typeof win.usedRatio === "number" && Number.isFinite(win.usedRatio)) {
    rem = (1 - win.usedRatio) * 100;
  }
  if (rem === null || !Number.isFinite(rem)) return null;
  return Math.max(0, Math.min(100, rem));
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

function normalizeWindowEntry(win, fallbackUsed, fallbackReset) {
  if (win && typeof win === "object") {
    if (win.status === "not_applicable") {
      return { status: "not_applicable", resetAt: "" };
    }
    if (win.status !== "known") {
      return { status: "unknown", resetAt: "" };
    }
    const exactRemaining = windowRemainingPercent(win);
    if (exactRemaining === null) {
      return { status: "unknown", resetAt: "" };
    }
    const used = Math.max(0, Math.min(100, Math.round(100 - exactRemaining)));
    const remaining = Math.max(0, 100 - used);
    const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
    const resetAt = typeof win.resetAt === "string" && win.resetAt.trim() ? win.resetAt.trim() : "";
    return {
      status: "known",
      used,
      remaining,
      exactRemaining,
      tone,
      resetAt,
      label: typeof win.label === "string" ? win.label.trim() : "",
    };
  }
  if (fallbackUsed !== undefined && fallbackUsed !== null) {
    const norm = normalizeQuotaWindow(fallbackUsed, fallbackReset);
    if (norm) {
      return {
        status: "known",
        ...norm,
        exactRemaining: relayQuotaPercent(fallbackUsed),
        label: "",
      };
    }
  }
  return null;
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
  if (wallet.status === "disabled" && wallet.present) return "按量钱包：未开启";
  return "";
}

export function formatQuotaSummary(quota) {
  if (!quota || quota.status === "unknown") {
    return quota && quota.error
      ? `5小时：未知 · 每周：未知（${quota.error}）`
      : "5小时：未知 · 每周：未知";
  }
  if (quota.status === "auth_rejected") {
    return "令牌已失效，需要重新登录";
  }
  const w5h = normalizeWindowEntry(quota.windows?.limit_5h, quota.limit5hUsed, quota.limit5hReset);
  const w7d = quota.sevenDayApplicability === "not_applicable" || quota.windows?.limit_7d?.status === "not_applicable"
    ? { status: "not_applicable" }
    : normalizeWindowEntry(quota.windows?.limit_7d, quota.limit7dUsed, quota.limit7dReset);
  const wMonthTotal = normalizeWindowEntry(quota.limitMonthTotal || quota.windows?.limit_month_total);
  const wMonthCode = normalizeWindowEntry(quota.limitMonthCode || quota.windows?.limit_month_code);

  const parts = [];
  parts.push(w5h?.status === "known" ? `5小时 剩余 ${w5h.remaining}%（已用 ${w5h.used}%）` : "5小时：未知");
  if (w7d?.status === "not_applicable") {
    parts.push("每周：不适用");
  } else if (w7d?.status === "known") {
    parts.push(`每周 剩余 ${w7d.remaining}%（已用 ${w7d.used}%）`);
  } else {
    parts.push("每周：未知");
  }
  if (wMonthTotal?.status === "known") {
    parts.push(`月总 剩余 ${wMonthTotal.remaining}%（已用 ${wMonthTotal.used}%）`);
  } else if (wMonthTotal?.status === "unknown") {
    parts.push("月总：未知");
  }
  if (wMonthCode?.status === "known") {
    parts.push(`月Code 剩余 ${wMonthCode.remaining}%（已用 ${wMonthCode.used}%）`);
  } else if (wMonthCode?.status === "unknown") {
    parts.push("月Code：未知");
  }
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

function walletAuthorized(wallet, now, allowWallet) {
  if (wallet === undefined || wallet === null) return true;
  if (typeof wallet !== "object") return false;
  const status = wallet.status;
  if (!status || status === "unknown") return false;
  if (wallet.observedAt && !isFreshTimestamp(wallet.observedAt, now)) return false;
  if (status === "enabled") return Boolean(allowWallet);
  return status === "disabled" || status === "not_applicable";
}

function collectAccountWindows(quota) {
  if (!quota || typeof quota !== "object") return [];
  const entries = new Map();
  if (quota.windows && typeof quota.windows === "object") {
    for (const [key, win] of Object.entries(quota.windows)) {
      entries.set(key, win);
    }
  }
  if (!entries.has("limit_5h") && quota.limit5hUsed !== undefined) {
    entries.set("limit_5h", {
      key: "limit_5h",
      label: "5小时",
      status: "known",
      usedPercent: quota.limit5hUsed,
      resetAt: quota.limit5hReset,
    });
  }
  if (!entries.has("limit_7d")) {
    if (quota.sevenDayApplicability === "not_applicable") {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "not_applicable" });
    } else if (quota.sevenDayApplicability === "unknown") {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "unknown" });
    } else if (quota.limit7dUsed !== undefined) {
      entries.set("limit_7d", {
        key: "limit_7d",
        label: "每周",
        status: "known",
        usedPercent: quota.limit7dUsed,
        resetAt: quota.limit7dReset,
      });
    } else {
      entries.set("limit_7d", { key: "limit_7d", label: "每周", status: "unknown" });
    }
  }
  if (quota.limitMonthTotal && !entries.has("limit_month_total")) {
    entries.set("limit_month_total", quota.limitMonthTotal);
  }
  if (quota.limitMonthCode && !entries.has("limit_month_code")) {
    entries.set("limit_month_code", quota.limitMonthCode);
  }
  return Array.from(entries.entries()).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export function relayQuotaFresh(quota, now = Date.now(), options = {}) {
  if (!quota || typeof quota !== "object" || quota.status !== "ok") return false;
  if (!isFreshTimestamp(quota.checkedAt, now)) return false;
  if (options.account?.userId && quota.principal?.userId && quota.principal.userId.trim() && quota.principal.userId.trim() !== options.account.userId) {
    return false;
  }
  if (quota.sevenDayApplicability === "unknown") return false;
  if (quota.sevenDayApplicability !== undefined && quota.sevenDayApplicability !== "known" && quota.sevenDayApplicability !== "not_applicable") {
    return false;
  }
  if (!walletAuthorized(quota.wallet, now, options.allowWallet)) return false;

  const checkExplicitWindow = (win) => {
    if (win === undefined || win === null) return true;
    if (typeof win !== "object") return false;
    if (win.status === "not_applicable") return true;
    if (win.status !== "known") return false;
    if (win.observedAt && !isFreshTimestamp(win.observedAt, now)) return false;
    if (!isResetValidForNow(win.resetAt, now)) return false;
    return windowRemainingPercent(win) !== null;
  };
  if (!checkExplicitWindow(quota.limitMonthTotal) || !checkExplicitWindow(quota.limitMonthCode)) return false;

  const windows = collectAccountWindows(quota);
  if (windows.length === 0) return false;
  let knownCount = 0;
  let has5h = false;
  for (const [key, win] of windows) {
    if (!win || typeof win !== "object") return false;
    if (win.status === "not_applicable") continue;
    if (win.status !== "known") return false;
    if (win.observedAt && !isFreshTimestamp(win.observedAt, now)) return false;
    if (!isResetValidForNow(win.resetAt, now)) return false;
    if (windowRemainingPercent(win) === null) return false;
    if (key === "limit_5h") has5h = true;
    knownCount += 1;
  }
  if (knownCount === 0) return false;
  if (!has5h && quota.windows?.limit_5h?.status !== "not_applicable") return false;
  return true;
}

export function relayAlternateAccounts(state) {
  return (state?.accounts || []).filter((account) => account.id && !account.current && account.id !== state.currentAccountId
    && account.status === "ready" && account.credentialSaved !== false && account.quota?.status !== "auth_rejected");
}

function longTermPressureBucket(quota) {
  if (!quota || typeof quota !== "object") return 0;
  let maxUsed = 0;
  const check = (win, fallbackUsed) => {
    const entry = normalizeWindowEntry(win, fallbackUsed);
    if (entry?.status === "known" && typeof entry.exactRemaining === "number") {
      const used = 100 - entry.exactRemaining;
      if (used > maxUsed) maxUsed = used;
    }
  };
  check(quota.windows?.limit_7d, quota.sevenDayApplicability === "not_applicable" ? undefined : quota.limit7dUsed);
  check(quota.limitMonthTotal || quota.windows?.limit_month_total);
  check(quota.limitMonthCode || quota.windows?.limit_month_code);
  if (maxUsed >= 90) return 3;
  if (maxUsed >= 75) return 2;
  if (maxUsed >= 50) return 1;
  return 0;
}

export function relayCandidates(state, now = Date.now(), options = {}) {
  const excluded = new Set(Array.isArray(state?.relay?.excludedByEvent) ? state.relay.excludedByEvent : []);
  const coreCandidates = new Map(
    (Array.isArray(state?.relay?.candidates) ? state.relay.candidates : [])
      .filter((item) => item && item.accountId)
      .map((item) => [item.accountId, item]),
  );

  return relayAlternateAccounts(state).flatMap((account) => {
    if (excluded.has(account.id)) return [];
    const coreCand = coreCandidates.get(account.id);
    // Trust server-admitted candidates in state.relay.candidates (evaluated with Go's freshness TTL)
    // so client-side 60s poll staleness never falsely rejects a Go-fresh relay target.
    if (!coreCand && !relayQuotaFresh(account.quota, now, { ...options, account })) return [];

    const windows = collectAccountWindows(account.quota);
    let bottleneckRemaining = Infinity;
    let bottleneckWindow = "";
    let remaining5h = null;
    let remaining7d = null;
    let remainingMonthTotal = null;
    let remainingMonthCode = null;
    let exhausted = false;

    for (const [key, win] of windows) {
      if (!win || win.status === "not_applicable") continue;
      const rem = windowRemainingPercent(win);
      if (rem === null || rem <= 0) {
        exhausted = true;
        break;
      }
      if (key === "limit_5h") remaining5h = rem;
      else if (key === "limit_7d") remaining7d = rem;
      else if (key === "limit_month_total") remainingMonthTotal = rem;
      else if (key === "limit_month_code") remainingMonthCode = rem;

      if (rem < bottleneckRemaining) {
        bottleneckRemaining = rem;
        bottleneckWindow = win.label || WINDOW_LABELS[key] || key;
      }
    }
    if (exhausted || !Number.isFinite(bottleneckRemaining)) return [];

    const newActivePenalty = account.current ? 0 : 1;
    const userPriority = typeof coreCand?.userPriority === "number"
      ? coreCand.userPriority
      : (typeof account.priority === "number" ? account.priority : 0);
    const pressureBucket = typeof coreCand?.longTermPressureBucket === "number"
      ? coreCand.longTermPressureBucket
      : longTermPressureBucket(account.quota);
    const netExecutableWork = typeof coreCand?.netExecutableWork === "number"
      ? coreCand.netExecutableWork
      : bottleneckRemaining - (account.current ? 0 : 0.5);

    return [{
      account,
      remaining5h,
      remaining7d,
      remainingMonthTotal,
      remainingMonthCode,
      sevenDayApplicability: account.quota.sevenDayApplicability || account.quota.windows?.limit_7d?.status || (remaining7d !== null ? "known" : "unknown"),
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

export function computeRelayWaitTarget(state, now = Date.now(), options = {}) {
  const coreWait = state?.waitTarget || state?.relay?.waitTarget;
  if (coreWait && typeof coreWait === "object" && coreWait.known && coreWait.waitUntil) {
    const ms = Date.parse(coreWait.waitUntil);
    if (Number.isFinite(ms) && ms > now) return coreWait;
  }

  let best = null;
  for (const account of state?.accounts || []) {
    if (!account || !account.id || account.status === "relogin_required" || account.credentialSaved === false) continue;
    const quota = account.quota;
    if (!quota || quota.status !== "ok") continue;
    if (quota.wallet && (quota.wallet.status === "unknown" || (quota.wallet.status === "enabled" && !options.allowWallet))) {
      continue;
    }

    const windows = collectAccountWindows(quota);
    let maxResetMs = 0;
    let maxWindow = "";
    let definite = true;
    let hasBlocking = false;

    for (const [key, win] of windows) {
      if (!win || win.status === "not_applicable") continue;
      if (win.status !== "known") {
        definite = false;
        break;
      }
      const rem = windowRemainingPercent(win);
      if (rem === null) {
        definite = false;
        break;
      }
      let resetMs = 0;
      let hasFutureReset = false;
      if (typeof win.resetAt === "string" && win.resetAt.trim()) {
        const parsed = Date.parse(win.resetAt);
        if (Number.isFinite(parsed) && parsed > now) {
          resetMs = parsed;
          hasFutureReset = true;
        } else {
          definite = false;
          break;
        }
      }
      if (rem <= 0) {
        hasBlocking = true;
        if (!hasFutureReset) {
          definite = false;
          break;
        }
        if (resetMs > maxResetMs) {
          maxResetMs = resetMs;
          maxWindow = win.label || WINDOW_LABELS[key] || key;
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
  } else if (candidate.sevenDayApplicability === "not_applicable") {
    parts.push("每周不适用");
  }
  if (typeof candidate.remainingMonthTotal === "number") {
    parts.push(`月总剩余 ${percent(candidate.remainingMonthTotal)}`);
  }
  if (typeof candidate.remainingMonthCode === "number") {
    parts.push(`月Code剩余 ${percent(candidate.remainingMonthCode)}`);
  }
  if (candidate.walletStatus === "enabled") {
    parts.push("按量钱包已开启");
  }
  return parts.join(" · ");
}
