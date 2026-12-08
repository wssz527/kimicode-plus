export const AUTO_QUOTA_STALE_MS = 60_000;

function clampPercent(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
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

export function formatQuotaSummary(quota) {
  if (!quota || quota.status === "unknown") {
    return quota && quota.error
      ? `5小时：未知 · 每周：未知（${quota.error}）`
      : "5小时：未知 · 每周：未知";
  }
  if (quota.status === "auth_rejected") {
    return "令牌已失效，需要重新登录";
  }
  const w5h = normalizeQuotaWindow(quota.limit5hUsed, quota.limit5hReset);
  const w7d = normalizeQuotaWindow(quota.limit7dUsed, quota.limit7dReset);
  const parts = [];
  parts.push(w5h ? `5小时 剩余 ${w5h.remaining}%（已用 ${w5h.used}%）` : "5小时：未知");
  parts.push(w7d ? `每周 剩余 ${w7d.remaining}%（已用 ${w7d.used}%）` : "每周：未知");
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

function relayQuotaPercent(used) {
  return typeof used === "number" && used >= 0 && used <= 100 ? 100 - used : null;
}

export function relayQuotaFresh(quota, now) {
  return quota?.status === "ok" && Date.parse(quota.checkedAt) >= now - AUTO_QUOTA_STALE_MS
    && relayQuotaPercent(quota.limit5hUsed) !== null && relayQuotaPercent(quota.limit7dUsed) !== null;
}

export function relayAlternateAccounts(state) {
  return (state?.accounts || []).filter((account) => account.id && !account.current && account.id !== state.currentAccountId
    && account.status === "ready" && account.credentialSaved !== false && account.quota?.status !== "auth_rejected");
}

export function relayCandidates(state, now) {
  return relayAlternateAccounts(state).flatMap((account) => {
    if (!relayQuotaFresh(account.quota, now)) return [];
    const remaining5h = relayQuotaPercent(account.quota.limit5hUsed);
    const remaining7d = relayQuotaPercent(account.quota.limit7dUsed);
    if (remaining5h <= 0 || remaining7d <= 0) return [];
    return [{ account, remaining5h, remaining7d }];
  }).sort((a, b) => Math.min(b.remaining5h, b.remaining7d) - Math.min(a.remaining5h, a.remaining7d)
    || (b.remaining5h + b.remaining7d) - (a.remaining5h + a.remaining7d));
}

export function relayQuotaLabel(candidate) {
  const percent = (value) => value < 0.1 ? "<0.1%" : `${Number(value.toFixed(1))}%`;
  return `5 小时剩余 ${percent(candidate.remaining5h)} · 每周剩余 ${percent(candidate.remaining7d)}`;
}

