import { createNode, observeTheme as bindTheme } from "../../../build/shared/dom.js";
export { createNode, bindTheme };
import stylesheet from "../styles/accounts.css";
import {
  describeQuotaFreshness,
  quotaDisplayWindows,
  formatQuotaSummary,
  formatResetTooltip,
  formatShortResetTime,
  formatWalletStatusLabel,
} from "../model/quota.js";
import { isSafeAvatarUrl } from "../services/accounts.js";

const PLUGIN_ID = "kimicode-plus.accounts";
const STYLE_ATTR = "data-ekdp-acc-style";

export function keychainLabel(backend) {
  if (backend === "MACOS_KEYCHAIN") return "macOS 钥匙串托管";
  if (backend === "WINDOWS_DPAPI") return "Windows DPAPI 托管";
  return "系统凭据库托管";
}

const accountStyles = globalThis[Symbol.for(`${PLUGIN_ID}.styles`)] ??= new WeakMap();

export function createStyleRegistry() {
  const releases = new Set();

  function resolveContainer(targetEl) {
    const doc = targetEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc) return null;
    const rootNode = typeof targetEl?.getRootNode === "function" ? targetEl.getRootNode() : doc;
    if (typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot) {
      return { doc, container: rootNode };
    }
    const container = doc.head || doc.documentElement;
    return container ? { doc, container } : null;
  }

  function acquire(targetEl) {
    const resolved = resolveContainer(targetEl);
    if (!resolved) return () => {};
    const { doc, container } = resolved;
    let entry = accountStyles.get(container);
    if (!entry) {
      const styleEl = doc.createElement("style");
      styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
      styleEl.textContent = stylesheet;
      container.append(styleEl);
      entry = { styleEl, refs: 0 };
      accountStyles.set(container, entry);
    }
    entry.refs += 1;
    const release = () => {
      if (!releases.delete(release)) return;
      entry.refs -= 1;
      if (entry.refs === 0) {
        entry.styleEl.remove?.();
        accountStyles.delete(container);
      }
    };
    releases.add(release);
    return release;
  }

  function disposeAll() {
    for (const release of releases) release();
  }

  return { acquire, disposeAll };
}

export function flushDisposers(list) {
  while (list.length > 0) {
    const fn = list.pop();
    try {
      if (typeof fn === "function") fn();
      else if (fn && typeof fn.dispose === "function") fn.dispose();
    } catch {
      // ignore cleanup failures
    }
  }
}

export function createAvatarEl(doc, name, avatarUrl) {
  const initial = ((name || "K").trim()[0] || "K").toUpperCase();
  const makeFallback = () => {
    const span = createNode(doc, "span", "ekdp-acc-avatar ekdp-acc-avatar--fallback");
    span.setAttribute("aria-hidden", "true");
    span.textContent = initial;
    return span;
  };
  if (isSafeAvatarUrl(avatarUrl)) {
    const img = createNode(doc, "img", "ekdp-acc-avatar");
    img.src = avatarUrl.trim();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("error", () => {
      if (img.parentNode) img.replaceWith(makeFallback());
    }, { once: true });
    return img;
  }
  return makeFallback();
}

export function createQuotaNode(doc, account) {
  const needsRelogin = account?.status === "relogin_required" || account?.quota?.status === "auth_rejected";
  if (needsRelogin) {
    const sub = createNode(doc, "div", "ekdp-acc-sub ekdp-acc-sub--warn", account.statusReason || "登录已失效，请先重新登录");
    return sub;
  }

  const now = Date.now();
  const quota = account?.quota;
  const rows = quotaDisplayWindows(quota);
  const freshness = describeQuotaFreshness(quota, now);
  const walletLabel = formatWalletStatusLabel(quota?.wallet, now);
  const hasMeters = rows.some(row => row.meter);
  const reasonText = freshness.reasons.join("、");
  const checkedSuffix = freshness.checkedAtState === "future" && freshness.checkedAtText
    ? `读取时间 ${freshness.checkedAtText}（未来时间）`
    : freshness.checkedAtState === "invalid"
      ? "读取时间异常"
      : freshness.checkedAtText
        ? `读取于 ${freshness.checkedAtText}`
        : "";

  if (!hasMeters) {
    const cls = freshness.reasons.length ? "ekdp-acc-sub ekdp-acc-sub--warn" : "ekdp-acc-sub";
    const node = createNode(doc, "div", cls, formatQuotaSummary(quota, now));
    const tipParts = [];
    if (!quota || typeof quota !== "object") tipParts.push("尚未读取额度");
    else if (reasonText) tipParts.push(reasonText);
    if (checkedSuffix) tipParts.push(checkedSuffix);
    if (tipParts.length) node.title = tipParts.join(" · ");
    return node;
  }

  const wrap = createNode(doc, "div", "ekdp-acc-quota-group ekdp-p-row ekdp-p-wrap");
  const staleLabel = freshness.stale
    ? (reasonText ? `上次读数（${reasonText}）` : "上次读数")
    : "";

  if (staleLabel) {
    const tag = createNode(doc, "span", "ekdp-acc-quota-item ekdp-acc-sub--warn", staleLabel);
    tag.title = [staleLabel, checkedSuffix].filter(Boolean).join(" · ");
    wrap.append(tag);
  }

  const appendMeter = (prefix, win) => {
    const item = createNode(doc, "span", "ekdp-acc-quota-item");
    const summaryText = `${prefix} 剩余 ${win.remaining}%（已用 ${win.used}%）`;
    const resetTip = formatResetTooltip(summaryText, win.resetAt, now);
    item.title = [staleLabel, resetTip, checkedSuffix].filter(Boolean).join(" · ");
    item.setAttribute("aria-label", staleLabel ? `${staleLabel} · ${summaryText}` : summaryText);

    const lbl = doc.createElement("span");
    lbl.textContent = `${prefix} 剩余 `;
    const pct = createNode(doc, "span", "ekdp-acc-quota-pct", `${win.remaining}%`);

    const track = createNode(doc, "span", "ekdp-acc-quota-track");
    track.setAttribute("aria-hidden", "true");
    const fill = doc.createElement("span");
    fill.className = `ekdp-acc-quota-fill${win.tone !== "ok" ? ` ekdp-acc-quota-fill--${win.tone}` : ""}`;
    fill.style.width = `${win.remaining}%`;
    track.append(fill);

    const usedEl = createNode(doc, "span", "ekdp-acc-quota-used", `已用 ${win.used}%`);

    item.append(lbl, pct, track, usedEl);
    wrap.append(item);
  };

  for (const { label, meter } of rows) {
    if (!meter) {
      const unknownText = `${label} 未知`;
      const item = createNode(doc, "span", "ekdp-acc-quota-item", unknownText);
      item.setAttribute("aria-label", staleLabel ? `${staleLabel} · ${unknownText}` : unknownText);
      item.title = [staleLabel, unknownText, checkedSuffix].filter(Boolean).join(" · ");
      wrap.append(item);
      continue;
    }
    appendMeter(label, meter);
  }
  if (walletLabel) {
    const walletEl = createNode(doc, "span", "ekdp-acc-quota-item ekdp-acc-sub--warn", walletLabel);
    if (quota?.wallet?.observedAt && typeof quota.wallet.observedAt === "string") {
      const wTime = formatShortResetTime(quota.wallet.observedAt);
      if (wTime && walletLabel.includes("（上次读数）")) walletEl.title = `${walletLabel} · 读取于 ${wTime}`;
      else if (wTime && walletLabel.includes("（时间异常）")) walletEl.title = `${walletLabel} · 读取时间 ${wTime}`;
    }
    wrap.append(walletEl);
  }

  return wrap;
}

function resolveOpenSettings(ctx) {
  if (typeof ctx?.host?.openSettings === "function") {
    return (tab) => ctx.host.openSettings(tab);
  }
  if (typeof ctx?.ui?.openSettings === "function") {
    return (tab) => ctx.ui.openSettings(tab);
  }
  return null;
}

export function createVaultLockedNotice(doc, kit, ctx, track, opts = {}) {
  const { compact = false, role = "status", onAfterNavigate = null } = opts;
  const openSettings = resolveOpenSettings(ctx);
  const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
  banner.setAttribute("role", role);
  banner.dataset.ekdpAccVaultLocked = "true";

  const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
  const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", compact ? "已锁定" : "账号保存已锁定");
  const desc = createNode(doc, "div", "ekdp-acc-banner-desc");
  const fallbackText = compact
    ? "请在设置中进入 KimiCode+ 解锁后再切换。"
    : "请在设置中进入 KimiCode+ 解锁后再保存或切换账号。";
  desc.textContent = openSettings
    ? (compact
        ? "请先在 KimiCode+ 解锁后再切换。"
        : "请先在 KimiCode+ 解锁后再保存或切换账号。")
    : fallbackText;
  copy.append(titleLine, desc);
  banner.append(copy);

  if (openSettings) {
    const actions = createNode(doc, "div", "ekdp-acc-banner-actions");
    actions.append(
      track(kit.createButton({
        label: "前往解锁",
        variant: "secondary",
        size: "sm",
        onClick: async () => {
          try {
            await openSettings("kimicode-plus");
            onAfterNavigate?.();
          } catch {
            desc.textContent = `无法自动打开，${fallbackText}`;
          }
        },
      })),
    );
    banner.append(actions);
  }

  return banner;
}

export function buildPreflightBody(doc, ctx, preflight, opts) {
  const {
    disposers,
    busyKind,
    error,
    showBack,
    hideVaultLockedNotice = false,
    onBack,
    onConfirm,
    onForceConfirm,
    onWaitUntilIdle,
    onRelogin,
    onCancel,
  } = opts;
  const kit = ctx.ui.kit;
  const track = (el) => {
    if (el && typeof el.dispose === "function") disposers.push(() => el.dispose());
    return el;
  };

  const target = preflight.target;
  const busySessions = Array.isArray(preflight.busySessions) ? preflight.busySessions : [];
  const impactItems = Array.isArray(preflight.impactItems) ? preflight.impactItems : [];
  const busyKeys = new Set(busySessions.map(item => `${item?.id || ""}:${item?.reason || ""}`));
  const extraImpactItems = impactItems.filter(item => item && !busyKeys.has(`${item.id || ""}:${item.reason || ""}`));
  const warnings = Array.isArray(preflight.warnings) ? preflight.warnings : [];
  const hasBusy = busySessions.length > 0;
  const canForce = preflight.canForceSwitch ?? (preflight.vaultUnlocked && !preflight.requiresLogin && !target.current);
  const busy = Boolean(busyKind);

  const body = createNode(doc, "div", "ekdp-acc-preflight-body ekdp-p-col");
  body.dataset.ekdpAccPreflight = "true";

  const head = createNode(doc, "div", "ekdp-acc-preflight-head ekdp-p-row");
  head.append(createAvatarEl(doc, target.label || target.nickname, target.avatar));

  const meta = createNode(doc, "div", "ekdp-acc-preflight-meta ekdp-p-col");
  const strong = doc.createElement("strong");
  strong.textContent = `切换到「${target.label || target.nickname || target.userId}」`;
  const small = doc.createElement("small");
  small.textContent = target.plan ? `套餐 ${target.plan}` : (target.nickname || target.userId || "");
  meta.append(strong, small);
  head.append(meta);
  body.append(head);

  if (preflight.requiresLogin) {
    const warn = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
    warn.setAttribute("role", "alert");
    warn.textContent = "该账号登录已失效，请先重新登录后再切换。";
    body.append(warn);
  }

  if (!preflight.vaultUnlocked && !hideVaultLockedNotice) {
    body.append(createVaultLockedNotice(doc, kit, ctx, track, {
      compact: true,
      role: "alert",
      onAfterNavigate: onCancel,
    }));
  }

  if (hasBusy) {
    const box = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    const boxTitle = createNode(doc, "div", "ekdp-acc-busy-head", `有 ${busySessions.length} 个会话正在运行`);
    box.append(boxTitle);

    const ul = createNode(doc, "ul", "ekdp-acc-busy-list ekdp-p-col");
    for (const session of busySessions) {
      const li = createNode(doc, "li", "ekdp-acc-busy-item ekdp-p-between");
      const titleSpan = createNode(doc, "span", "ekdp-acc-busy-title");
      titleSpan.title = session.title || session.id || "";
      titleSpan.textContent = session.title || session.id || "未命名会话";
      const reasonSpan = createNode(doc, "span", "ekdp-acc-busy-reason", session.reason || "运行中");
      li.append(titleSpan, reasonSpan);
      ul.append(li);
    }
    box.append(ul);

    const tip = createNode(doc, "p", "ekdp-acc-note", "建议空闲后自动切换。立即切换可能影响正在进行的回复，待确认操作不会自动通过。");
    box.append(tip);
    body.append(box);
  }

  if (extraImpactItems.length > 0) {
    const impactBox = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    impactBox.append(createNode(doc, "div", "ekdp-acc-busy-head", `以下 ${extraImpactItems.length} 个会话可能受影响`));
    const ul = createNode(doc, "ul", "ekdp-acc-busy-list ekdp-p-col");
    for (const item of extraImpactItems) {
      const li = createNode(doc, "li", "ekdp-acc-busy-item ekdp-p-between");
      const titleSpan = createNode(doc, "span", "ekdp-acc-busy-title");
      titleSpan.title = item.title || item.id || "";
      titleSpan.textContent = item.title || item.id || "未命名会话";
      const reasonSpan = createNode(doc, "span", "ekdp-acc-busy-reason", `${item.reason || "可能受影响"}${item.impactOnly ? "（仅提醒）" : ""}`);
      li.append(titleSpan, reasonSpan);
      ul.append(li);
    }
    impactBox.append(ul);
    body.append(impactBox);
  }

  if (warnings.length > 0 && !preflight.requiresLogin) {
    const list = createNode(doc, "ul", "ekdp-acc-warnings");
    for (const item of warnings) {
      const li = doc.createElement("li");
      li.textContent = item;
      list.append(li);
    }
    body.append(list);
  }

  if (error) {
    const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
    errEl.setAttribute("role", "alert");
    errEl.textContent = error;
    body.append(errEl);
  }

  const actions = createNode(doc, "div", "ekdp-acc-footer-actions");

  if (showBack && typeof onBack === "function") {
    actions.append(
      track(kit.createButton({
        label: "返回列表",
        variant: "ghost",
        size: "sm",
        disabled: busy,
        onClick: onBack,
      })),
    );
  }

  actions.append(
    track(kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: busy,
      onClick: onCancel,
    })),
  );

  if (preflight.requiresLogin) {
    actions.append(
      track(kit.createButton({
        label: busy ? "准备中…" : "重新登录",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.vaultUnlocked,
        loading: busy,
        onClick: onRelogin,
      })),
    );
  } else if (hasBusy) {
    actions.append(
      track(kit.createButton({
        label: busyKind === "force" ? "切换中…" : "仍然立即切换",
        variant: "secondary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "force",
        onClick: onForceConfirm,
      })),
      track(kit.createButton({
        label: busyKind === "wait" ? "排队中…" : "空闲后自动切换",
        variant: "primary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "wait",
        onClick: onWaitUntilIdle,
      })),
    );
  } else {
    actions.append(
      track(kit.createButton({
        label: busyKind === "confirm" ? "切换中…" : "确认切换",
        variant: "primary",
        size: "sm",
        disabled: busy || !preflight.canSwitch,
        loading: busyKind === "confirm",
        onClick: onConfirm,
      })),
    );
  }

  body.append(actions);
  return body;
}
