import stylesheet from "../styles/accounts.css";
import {
  normalizeQuotaWindow,
  formatQuotaSummary,
  formatResetTooltip,
  formatWalletStatusLabel,
  windowRemainingPercent,
} from "../model/quota.js";
import { isSafeAvatarUrl } from "../services/accounts.js";

const PLUGIN_ID = "kimicode-plus.accounts";
const STYLE_ATTR = "data-ekdp-acc-style";

export function createNode(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function keychainLabel(backend) {
  if (backend === "MACOS_KEYCHAIN") return "macOS 钥匙串托管";
  if (backend === "WINDOWS_DPAPI") return "Windows DPAPI 托管";
  return "系统凭据库托管";
}

export function bindTheme(ctx, root) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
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
  const needsRelogin = account.status === "relogin_required" || account.quota?.status === "auth_rejected";
  if (needsRelogin) {
    const sub = createNode(doc, "div", "ekdp-acc-sub ekdp-acc-sub--warn", account.statusReason || "令牌已失效，请先重新登录后再切换");
    return sub;
  }

  const quota = account.quota;
  const resolveMeter = (win, legacyUsed, legacyReset) => {
    if (win && typeof win === "object") {
      if (win.status !== "known") return null;
      const remExact = windowRemainingPercent(win);
      if (remExact === null) return null;
      const used = Math.max(0, Math.min(100, Math.round(100 - remExact)));
      const remaining = Math.max(0, 100 - used);
      const tone = remaining <= 15 ? "danger" : remaining <= 40 ? "warn" : "ok";
      const resetAt = typeof win.resetAt === "string" && win.resetAt.trim() ? win.resetAt.trim() : "";
      return { used, remaining, tone, resetAt };
    }
    return normalizeQuotaWindow(legacyUsed, legacyReset);
  };
  const w5h = quota ? resolveMeter(quota.windows?.limit_5h, quota.limit5hUsed, quota.limit5hReset) : null;
  const sevenDayNotApplicable = quota?.sevenDayApplicability === "not_applicable"
    || quota?.windows?.limit_7d?.status === "not_applicable";
  const w7d = quota && !sevenDayNotApplicable
    ? resolveMeter(quota.windows?.limit_7d, quota.limit7dUsed, quota.limit7dReset)
    : null;
  const wMonthTotal = quota ? resolveMeter(quota.limitMonthTotal || quota.windows?.limit_month_total) : null;
  const wMonthCode = quota ? resolveMeter(quota.limitMonthCode || quota.windows?.limit_month_code) : null;
  const walletLabel = formatWalletStatusLabel(quota?.wallet);

  if (!w5h && !w7d && !wMonthTotal && !wMonthCode) {
    const sub = createNode(doc, "div", "ekdp-acc-sub");
    if (account.current) {
      sub.textContent = "当前活跃账号（官方「套餐用量」区显示实时额度）";
    } else {
      sub.textContent = formatQuotaSummary(quota);
    }
    return sub;
  }

  const wrap = createNode(doc, "div", "ekdp-acc-quota-group ekdp-p-row ekdp-p-wrap");

  const appendMeter = (prefix, win) => {
    const item = createNode(doc, "span", "ekdp-acc-quota-item");
    const summaryText = `${prefix} 剩余 ${win.remaining}%（已用 ${win.used}%）`;
    item.title = formatResetTooltip(summaryText, win.resetAt);
    item.setAttribute("aria-label", summaryText);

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

  if (w5h) appendMeter("5小时", w5h);
  if (w7d) appendMeter("每周", w7d);
  else if (sevenDayNotApplicable) {
    wrap.append(createNode(doc, "span", "ekdp-acc-quota-item", "每周：不适用"));
  }
  if (wMonthTotal) appendMeter("月总", wMonthTotal);
  if (wMonthCode) appendMeter("月Code", wMonthCode);
  if (walletLabel) {
    const wTone = quota?.wallet?.status === "enabled" || quota?.wallet?.status === "unknown"
      ? " ekdp-acc-sub--warn"
      : "";
    wrap.append(createNode(doc, "span", `ekdp-acc-quota-item${wTone}`, walletLabel));
  }

  if (account.current) {
    const hint = createNode(doc, "span", "ekdp-acc-sub", "· 实时用量见官方套餐区");
    wrap.append(hint);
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
  const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", compact ? "加密凭据库已锁定" : "本地加密凭据库当前已锁定");
  const desc = createNode(doc, "div", "ekdp-acc-banner-desc");
  const fallbackText = compact
    ? "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或迁移后再切换账号。"
    : "请从左侧设置进入「KimiCode+」→「安全与凭据保险库」解锁或完成迁移后，再执行保存账号、刷新额度或安全切号。";
  desc.textContent = openSettings
    ? (compact
        ? "请先在 KimiCode+「安全与凭据保险库」中解锁后再切换账号。"
        : "请先在 KimiCode+「安全与凭据保险库」中解锁凭据库后，再执行保存账号、刷新额度或安全切号。")
    : fallbackText;
  copy.append(titleLine, desc);
  banner.append(copy);

  if (openSettings) {
    const actions = createNode(doc, "div", "ekdp-acc-banner-actions");
    actions.append(
      track(kit.createButton({
        label: "前往 KimiCode+ 解锁保险库",
        variant: "secondary",
        size: "sm",
        onClick: async () => {
          try {
            await openSettings("kimicode-plus");
            onAfterNavigate?.();
          } catch {
            desc.textContent = `无法自动跳转，${fallbackText}`;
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
  small.textContent = target.plan ? `套餐：${target.plan}` : (target.nickname || target.userId || "");
  meta.append(strong, small);
  head.append(meta);
  body.append(head);

  if (preflight.requiresLogin) {
    const warn = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
    warn.setAttribute("role", "alert");
    warn.textContent = "该账号保存的令牌已失效，无法直接切换。请先重新登录后再切换。";
    body.append(warn);
  }

  if (!preflight.vaultUnlocked) {
    body.append(createVaultLockedNotice(doc, kit, ctx, track, {
      compact: true,
      role: "alert",
      onAfterNavigate: onCancel,
    }));
  }

  if (hasBusy) {
    const box = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    const boxTitle = createNode(doc, "div", "ekdp-acc-busy-head", `以下 ${busySessions.length} 个会话仍在运行中：`);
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

    const tip = createNode(doc, "p", "ekdp-acc-note", "建议选择「排队等待空闲后切号」，待当前回合与待审批操作完成后自动切换；也可选择立即切换，受影响运行中会话后续步骤将改用新账号（首次不命中缓存），进行中的流式请求不保证不受影响，待处理官方审批不会被预先批准。");
    box.append(tip);
    body.append(box);
  }

  if (extraImpactItems.length > 0) {
    const impactBox = createNode(doc, "div", "ekdp-acc-busy-box ekdp-p-col");
    impactBox.append(createNode(doc, "div", "ekdp-acc-busy-head", `以下 ${extraImpactItems.length} 个会话可能受切号影响：`));
    const ul = createNode(doc, "ul", "ekdp-acc-busy-list ekdp-p-col");
    for (const item of extraImpactItems) {
      const li = createNode(doc, "li", "ekdp-acc-busy-item ekdp-p-between");
      const titleSpan = createNode(doc, "span", "ekdp-acc-busy-title");
      titleSpan.title = item.title || item.id || "";
      titleSpan.textContent = item.title || item.id || "未命名会话";
      const reasonSpan = createNode(doc, "span", "ekdp-acc-busy-reason", `${item.reason || "受影响"}${item.impactOnly ? "（仅影响提示）" : ""}`);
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
        label: busyKind === "force" ? "正在切换…" : "仍然立即切换",
        variant: "secondary",
        size: "sm",
        disabled: busy || !canForce,
        loading: busyKind === "force",
        onClick: onForceConfirm,
      })),
      track(kit.createButton({
        label: busyKind === "wait" ? "正在排队…" : "排队等待空闲后切号",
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
        label: busyKind === "confirm" ? "正在切换…" : "确认切换",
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

