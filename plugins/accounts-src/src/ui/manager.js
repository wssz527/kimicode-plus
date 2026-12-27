import { buildPreflightBody, createAvatarEl, createNode, createQuotaNode, createVaultLockedNotice, bindTheme, flushDisposers, keychainLabel } from "./common.js";
import { computeRelayWaitTarget, formatShortResetTime, relayCandidates } from "../model/quota.js";
import {
  buildSwitchBindingParams,
  evaluateDirectSwitch,
  dispatchAccountSwitched,
  formatError,
  isConfirmationStaleError,
  preflightAccount,
} from "../services/accounts.js";
import { createRelaySettings } from "./relay-settings.js";
import { createAccountsOnboardingGuide } from "./guide.js";

const MAX_LABEL_LENGTH = 80;

function openDeleteConfirmModal(ctx, styles, fallbackContainer, account, { onConfirmed, onSettled }) {
  const doc = fallbackContainer?.ownerDocument || document;
  const kit = ctx.ui.kit;
  const modalDisposers = [];
  let modal = null;
  let releaseStyle = null;
  let submitting = false;
  let closed = false;

  const content = createNode(doc, "div", "ekdp-acc-root ekdp-acc-modal-content");
  const stopTheme = bindTheme(ctx, content);

  const targetBox = createNode(doc, "div", "ekdp-acc-delete-target ekdp-p-row");
  targetBox.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
  const targetMeta = createNode(doc, "div", "ekdp-acc-preflight-meta ekdp-p-col");
  const targetName = doc.createElement("strong");
  targetName.textContent = account.label || account.nickname || account.userId;
  const targetSub = doc.createElement("small");
  targetSub.textContent = account.plan
    ? `${account.nickname || account.userId} · ${account.plan}`
    : (account.nickname || account.userId || "");
  targetMeta.append(targetName, targetSub);
  targetBox.append(targetMeta);

  const desc = createNode(doc, "p", "ekdp-acc-note", "确定删除该已保存账号吗？这会移除本地保存的登录信息，不会退出当前登录。");

  const errorEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
  errorEl.setAttribute("role", "alert");
  errorEl.style.display = "none";

  content.append(targetBox, desc, errorEl);

  const footer = createNode(doc, "div", "ekdp-acc-footer-actions");

  let cancelBtn = null;
  let confirmBtn = null;

  const teardown = () => {
    if (closed) return;
    closed = true;
    flushDisposers(modalDisposers);
    const currentModal = modal;
    modal = null;
    currentModal?.dispose?.();
    stopTheme();
    const currentRelease = releaseStyle;
    releaseStyle = null;
    currentRelease?.();
    if (!submitting) onSettled();
  };

  const renderButtons = () => {
    flushDisposers(modalDisposers);
    footer.replaceChildren();
    cancelBtn = kit.createButton({
      label: "取消",
      variant: "secondary",
      size: "sm",
      disabled: submitting,
      onClick: () => teardown(),
    });
    confirmBtn = kit.createButton({
      label: submitting ? "删除中…" : "确认删除",
      variant: "danger",
      size: "sm",
      disabled: submitting,
      loading: submitting,
      onClick: async () => {
        if (submitting || closed) return;
        submitting = true;
        errorEl.style.display = "none";
        errorEl.textContent = "";
        renderButtons();
        try {
          await ctx.core.request("accounts.delete", { id: account.id, confirm: true });
        } catch (cause) {
          submitting = false;
          if (closed) onSettled();
          else {
            errorEl.textContent = formatError(cause);
            errorEl.style.display = "flex";
            renderButtons();
          }
          return;
        }
        try {
          teardown();
          await onConfirmed();
        } finally {
          submitting = false;
          onSettled();
        }
      },
    });
    modalDisposers.push(() => cancelBtn.dispose(), () => confirmBtn.dispose());
    footer.append(cancelBtn, confirmBtn);
  };

  renderButtons();
  content.append(footer);

  const modalOptions = {
    title: "确认删除账号",
    content,
    onClose: () => teardown(),
  };

  releaseStyle = styles?.acquire?.(doc.documentElement) || null;
  try {
    modal = kit.createModal(modalOptions);
  } catch {
    releaseStyle?.();
    releaseStyle = styles?.acquire?.(fallbackContainer) || null;
    try {
      modal = kit.createModal({ ...modalOptions, container: fallbackContainer });
    } catch (cause) {
      teardown();
      throw cause;
    }
  }

  return {
    dispose() {
      teardown();
    },
  };
}

export function mountAccountManager(ctx, element, shared, surface) {
  const { styles, accounts: sharedAccounts, transactions, relay, quickSwitch, refreshQuotas } = shared;
  const doc = element.ownerDocument || document;
  const kit = ctx.ui.kit;
  const isFallback = element.dataset?.ekdpSlotFallback === "true";
  const releaseStyle = styles.acquire(element);
  const root = createNode(doc, surface === "settings" ? "section" : "div", "ekdp-acc-root ekdp-p-root");
  root.dataset.ekdpAccountsView = surface;
  const stopTheme = bindTheme(ctx, root);
  element.replaceChildren(root);

  const beforeRows = createNode(doc, "div", "ekdp-acc-region");
  const statusRegion = createNode(doc, "div", "ekdp-acc-region");
  const afterRows = createNode(doc, "div", "ekdp-acc-region");
  const listWrap = createNode(doc, "div", "ekdp-kit-list-wrap");
  const listEl = createNode(doc, "ul", "ekdp-kit-list");
  const rows = new Map();
  listWrap.append(listEl);
  const renderDisposers = [];
  const guide = createAccountsOnboardingGuide(doc);
  const relaySettings = createRelaySettings(doc, kit, relay);
  const lifecycle = new AbortController();
  root.append(beforeRows, guide.element, relaySettings.element, statusRegion, listWrap, afterRows);

  let disposed = false;
  let state;
  let loading = true;
  let busyAction;
  let error;
  let loadError;
  let notice;
  let backupWarning;
  let renamingId;
  let renameText = "";
  let preflight;
  let preflightId;
  let preflightToken = 0;
  let preflightAbort;
  let preflightAbortCleanup;
  let switchError;
  let deleteModal;
  let editComposing = false;

  const blocked = () => Boolean(transactions.active);

  function clearPreflightAbort() {
    preflightAbortCleanup?.();
    preflightAbortCleanup = null;
    preflightAbort?.abort();
    preflightAbort = null;
  }

  function nextPreflightRequest() {
    clearPreflightAbort();
    const controller = new AbortController();
    if (lifecycle.signal.aborted) {
      controller.abort();
    } else {
      const onDispose = () => controller.abort();
      lifecycle.signal.addEventListener("abort", onDispose, { once: true });
      preflightAbortCleanup = () => lifecycle.signal.removeEventListener("abort", onDispose);
    }
    preflightAbort = controller;
    return { token: ++preflightToken, signal: controller.signal };
  }

  async function runAction(name, work, showError = cause => { error = formatError(cause); }) {
    if (disposed || blocked()) return;
    const release = transactions.acquire(name);
    if (!release) return;
    busyAction = name;
    error = null;
    notice = null;
    render();
    try {
      await work();
    } catch (cause) {
      if (!disposed) await showError(cause);
    } finally {
      busyAction = null;
      release();
    }
  }

  const handleRefreshQuotas = () => runAction("refresh-quotas", async () => {
    await refreshQuotas();
    if (disposed) return;
    notice = "已刷新账号额度。";
    await sharedAccounts.load();
  });

  const handleSaveCurrent = () => runAction("save-current", async () => {
    const saved = await ctx.core.request("accounts.saveCurrent", {});
    if (disposed) return;
    notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
    await sharedAccounts.load();
  });

  function cancelPreflight() {
    preflightToken += 1;
    clearPreflightAbort();
    preflight = null;
    preflightId = null;
    switchError = null;
  }

  const handleBeginAdd = reloginAccountId => runAction(reloginAccountId ? `relogin:${reloginAccountId}` : "begin-add", async () => {
    cancelPreflight();
    await ctx.core.request("accounts.beginAdd", reloginAccountId ? { reloginAccountId } : {});
    if (!disposed) await sharedAccounts.load();
  });

  const handleCompleteAdd = (cancel = false) => runAction("complete-add", async () => {
    const result = await (cancel ? sharedAccounts.cancelAdd() : sharedAccounts.detectCompletedAdd());
    if (disposed) return;
    if (result?.cancelled) notice = "已取消添加账号。";
    else if (result?.completed && result.account) notice = `已保存账号「${result.account.label || result.account.nickname}」。`;
    else if (result?.reason) notice = result.reason;
    await sharedAccounts.load();
  });

  async function executeSwitch(id, targetPreflight, { waitUntilIdle = false, force = false, pending = false, binding = null, token = preflightToken } = {}) {
    switchError = null;
    const payload = { id };
    if (force) payload.force = true;
    else if (waitUntilIdle) payload.waitUntilIdle = true;
    if (force) payload.confirmForce = true;
    if (!pending && targetPreflight) {
      Object.assign(payload, binding || buildSwitchBindingParams(targetPreflight, state, { includeWhenMissing: force }));
    }
    const result = await ctx.core.request("accounts.switch", payload);
    if (disposed || (!pending && preflightToken !== token)) return;
    if (result?.queued && result.pendingSwitch?.targetId === id) {
      notice = `已排队，空闲后自动切换到「${result.pendingSwitch.targetLabel || id}」。`;
    } else if (result?.switched && result.account?.id === id) {
      dispatchAccountSwitched();
      notice = `已切换到「${result.account.label || result.account.nickname || id}」。`;
      backupWarning = result.backupCleanupWarning || null;
    } else {
      throw new Error("切号结果未确认，请核对当前账号。");
    }
    cancelPreflight();
    await sharedAccounts.load();
  }

  async function handleStaleSwitchError(id, cause, token, fallbackToTopError = false) {
    const message = formatError(cause);
    if (isConfirmationStaleError(cause) && preflightId === id && preflightToken === token) {
      switchError = message;
      const req = nextPreflightRequest();
      try {
        const fresh = await preflightAccount(ctx.core, id, { signal: req.signal });
        if (!disposed && preflightToken === req.token && preflightId === id) {
          preflight = fresh;
        }
      } catch {
        if (fallbackToTopError && !disposed && preflightToken === req.token) {
          error = message;
          cancelPreflight();
        }
      }
      if (!disposed) render();
      return;
    }
    if (fallbackToTopError) {
      error = message;
      cancelPreflight();
    } else {
      switchError = message;
    }
  }

  const handleOpenSwitch = account => {
    if (!account?.id || account.current || account.status === "relogin_required" || state?.vaultUnlocked !== true) return;
    return runAction(`switch:${account.id}`, async () => {
      cancelPreflight();
      const id = account.id;
      const origin = state;
      const req = nextPreflightRequest();
      preflightId = id;
      const result = await preflightAccount(ctx.core, id, { signal: req.signal });
      if (disposed || preflightToken !== req.token || preflightId !== id) return;
      const binding = evaluateDirectSwitch(result, origin, state, id);
      if (binding) {
        try {
          await executeSwitch(id, result, { binding, token: req.token });
        } catch (cause) {
          if (!disposed) await handleStaleSwitchError(id, cause, req.token, true);
        }
        return;
      }
      preflight = result;
    }, cause => {
      cancelPreflight();
      error = formatError(cause);
    });
  };

  const handleConfirmSwitch = (id, waitUntilIdle, force = false, pending = false) => {
    if (pending ? state?.pendingSwitch?.targetId !== id : preflightId !== id || preflight?.target?.id !== id) return;
    const token = preflightToken;
    const currentPreflight = preflight;
    return runAction(pending ? "force-pending" : force ? "switch:force" : waitUntilIdle ? "switch:wait" : "switch:confirm", async () => {
      await executeSwitch(id, currentPreflight, { waitUntilIdle, force, pending, token });
    }, async cause => {
      if (pending) {
        error = formatError(cause);
        return;
      }
      await handleStaleSwitchError(id, cause, token, false);
    });
  };

  const handleCancelPending = () => runAction("cancel-pending", async () => {
    await ctx.core.request("accounts.cancelPending", {});
    if (disposed) return;
    notice = "已取消排队。";
    await sharedAccounts.load();
  });

  function cancelRename() {
    renamingId = null;
    renameText = "";
    editComposing = false;
  }

  function handleRenameSubmit(id) {
    const label = renameText.trim();
    if (!label || editComposing || renamingId !== id || blocked() || disposed) return;
    if (label.length > MAX_LABEL_LENGTH) {
      error = `账号名称不能超过 ${MAX_LABEL_LENGTH} 个字符。`;
      render();
      return;
    }
    return runAction(`rename:${id}`, async () => {
      await ctx.core.request("accounts.rename", { id, label });
      if (disposed) return;
      cancelRename();
      notice = "已更新账号名称。";
      await sharedAccounts.load();
    });
  }

  function handleOpenDelete(account) {
    if (disposed || deleteModal || blocked()) return;
    const release = transactions.acquire("delete");
    let settled = false;
    const onSettled = () => {
      if (settled) return;
      settled = true;
      deleteModal = undefined;
      release();
    };
    try {
      const modal = openDeleteConfirmModal(ctx, styles, root, account, {
        onSettled,
        async onConfirmed() {
          if (!disposed) {
            if (preflightId === account.id) cancelPreflight();
            notice = `已从已保存列表中删除账号「${account.label || account.nickname}」。`;
          }
          await sharedAccounts.load();
        },
      });
      if (!settled) deleteModal = modal;
    } catch (cause) {
      error = formatError(cause);
      onSettled();
      render();
    }
  }

  function track(el) {
    if (el && typeof el.dispose === "function") {
      renderDisposers.push(() => el.dispose());
    }
    return el;
  }

  function render() {
    if (disposed) return;
    flushDisposers(renderDisposers);
    beforeRows.replaceChildren();
    statusRegion.replaceChildren();
    afterRows.replaceChildren();

    const accounts = Array.isArray(state?.accounts) ? state.accounts : [];
    const vaultUnlocked = state?.vaultUnlocked === true;
    const currentAlreadySaved = Boolean(state?.currentAccountId);
    if (!loading && state) guide.syncAccountCount(accounts.length);

    // Header
    const header = createNode(doc, "div", "ekdp-acc-header ekdp-p-row ekdp-p-wrap ekdp-p-between");
    const titleGroup = createNode(doc, "div", "ekdp-acc-header-title ekdp-p-wrap");
    const heading = createNode(doc, "h3", "ekdp-acc-heading", "多账号管理");
    titleGroup.append(heading);

    if (!loading && state) {
      titleGroup.append(
        track(kit.createBadge({
          label: `${accounts.length} 个已保存`,
          tone: accounts.length > 0 ? "info" : "neutral",
        })),
      );
      if (vaultUnlocked) {
        titleGroup.append(
          track(kit.createBadge({
            label: state.vaultOsKeychain ? keychainLabel(state.vaultOsKeychainBackend) : "已解锁",
            tone: "success",
          })),
        );
      }
    }

    const headerActions = createNode(doc, "div", "ekdp-acc-header-actions");
    if (vaultUnlocked && accounts.length > 0) {
      headerActions.append(
        track(kit.createButton({
          label: busyAction === "refresh-quotas" ? "刷新中…" : "刷新额度",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "refresh-quotas",
          onClick: () => void handleRefreshQuotas(),
        })),
      );
    }
    if (accounts.length > 1) {
      headerActions.append(
        track(kit.createButton({
          label: "快速切号",
          variant: "ghost",
          size: "sm",
          disabled: blocked(),
          onClick: () => quickSwitch.open(),
        })),
      );
    }

    header.append(titleGroup, headerActions);
    beforeRows.append(header, createNode(doc, "p", "ekdp-acc-intro", "一眼看剩余额度，换个账号继续当前任务。"));
    const current = accounts.find(account => account.current || account.id === state?.currentAccountId);
    const wt = (state?.waitTarget || state?.relay?.waitTarget) && computeRelayWaitTarget(state);
    const target = relayCandidates(state)[0]?.account;
    if (wt?.known && wt.waitUntil) {
      const timeStr = formatShortResetTime(wt.waitUntil);
      const winText = wt.blockingWindow ? `${wt.blockingWindow} ` : "";
      beforeRows.append(createNode(doc, "p", "ekdp-acc-note", `暂无可用账号，预计「${wt.label || wt.accountId}」最快 ${winText}${timeStr} 恢复，届时请刷新确认。`));
    } else if (current && target) {
      const name = account => account.label || account.nickname || account.userId || account.id;
      beforeRows.append(createNode(doc, "p", "ekdp-acc-note", `当前「${name(current)}」 → 可切换到「${name(target)}」`));
    }

    if (isFallback) {
      const fb = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--info");
      fb.setAttribute("role", "status");
      fb.textContent = "当前在兼容视图中显示多账号管理。";
      beforeRows.append(fb);
    }

    if (error || loadError) {
      const errBox = createNode(doc, "div", "ekdp-acc-alert ekdp-acc-alert--danger");
      errBox.setAttribute("role", "alert");
      const errText = doc.createElement("span");
      errText.textContent = error || loadError;
      errBox.append(errText);
      if (!state) {
        errBox.append(
          track(kit.createButton({
            label: "重试",
            variant: "secondary",
            size: "sm",
            onClick: () => {
              loading = true;
              render();
              void sharedAccounts.load();
            },
          })),
        );
      }
      beforeRows.append(errBox);
    }

    if (notice) {
      const okBox = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
      okBox.setAttribute("role", "status");
      okBox.textContent = notice;
      beforeRows.append(okBox);
    }

    if (backupWarning) {
      const warnBox = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
      warnBox.setAttribute("role", "status");
      warnBox.textContent = backupWarning;
      beforeRows.append(warnBox);
    }

    if (state?.vaultOsKeychainRetryable) {
      beforeRows.append(createNode(doc, "p", "ekdp-acc-note", "暂时无法访问系统钥匙串，可在增强设置中重试。"));
    } else if (state && !vaultUnlocked) {
      beforeRows.append(createVaultLockedNotice(doc, kit, ctx, track));
    }

    // Pending Switch Banner
    if (state?.pendingSwitch) {
      const pending = state.pendingSwitch;
      const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0
        ? pending.busySessionIds.length
        : 1;
      const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccPending = "true";

      const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
      const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", `等待切换到「${pending.targetLabel || pending.targetId}」`);
      titleLine.append(track(kit.createBadge({ label: `等待 ${busyCount} 个会话`, tone: "warning" })));
      const desc = createNode(doc, "div", "ekdp-acc-banner-desc", "所有运行中的会话空闲后会自动切换。");
      copy.append(titleLine, desc);

      const bannerActions = createNode(doc, "div", "ekdp-acc-banner-actions");
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "force-pending" ? "切换中…" : "立即切换",
          variant: "primary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "force-pending",
          onClick: () => void handleConfirmSwitch(pending.targetId, false, true, true),
        })),
        track(kit.createButton({
          label: busyAction === "cancel-pending" ? "取消中…" : "取消排队",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "cancel-pending",
          onClick: () => void handleCancelPending(),
        })),
      );

      banner.append(copy, bannerActions);
      beforeRows.append(banner);
    }

    // Guided Add / Relogin Flow Banner
    if (state?.addFlow?.active) {
      const flow = state.addFlow;
      const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-p-row ekdp-p-wrap ekdp-p-between");
      banner.setAttribute("role", "status");
      banner.dataset.ekdpAccAddflow = "true";

      const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
      const titleLine = createNode(doc, "div", "ekdp-acc-banner-title", flow.mode === "relogin" ? "正在重新登录账号" : "正在添加另一个账号");
      titleLine.append(track(kit.createBadge({ label: "自动检测中", tone: "info" })));
      const settingsSurface = surface === "settings";
      const desc = createNode(doc, "div", "ekdp-acc-banner-desc", settingsSurface
        ? "已备份当前账号。请前往官方账户页退出并登录新账号，完成后会自动保存。"
        : "已备份当前账号。请在官方账户区退出并登录新账号，完成后会自动保存。");
      copy.append(titleLine, desc);

      const bannerActions = createNode(doc, "div", "ekdp-acc-banner-actions");
      if (settingsSurface && typeof ctx.ui.openSettings === "function") {
        bannerActions.append(track(kit.createButton({
          label: "前往官方账户页", variant: "ghost", size: "sm", disabled: blocked(),
          onClick: () => void ctx.ui.openSettings("account").catch(() => {}),
        })));
      }
      bannerActions.append(
        track(kit.createButton({
          label: busyAction === "complete-add" ? "检测中…" : "检测并保存",
          variant: "primary",
          size: "sm",
          disabled: blocked(),
          loading: busyAction === "complete-add",
          onClick: () => void handleCompleteAdd(false),
        })),
        track(kit.createButton({
          label: "取消",
          variant: "secondary",
          size: "sm",
          disabled: blocked(),
          onClick: () => void handleCompleteAdd(true),
        })),
      );

      banner.append(copy, bannerActions);
      beforeRows.append(banner);
    }

    // Account List / Loading / Empty State
    if (loading) {
      statusRegion.append(track(kit.createLoadingState({ label: "正在读取已保存账号…" })));
    } else if (accounts.length === 0) {
      const emptyDesc = state?.signedIn
        ? `当前已登录「${state.currentProfile?.nickname || "Kimi Code 账号"}」，点击下方「保存当前账号」即可加入切换列表。`
        : "请先在官方账户区登录 Kimi Code 订阅账号，再点击「保存当前账号」。";
      statusRegion.append(
        track(kit.createEmptyState({
          title: "暂未保存账号",
          description: emptyDesc,
          action: state?.signedIn
            ? {
              label: busyAction === "save-current" ? "保存中…" : "保存当前账号",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || blocked(),
              loading: busyAction === "save-current",
              onClick: () => void handleSaveCurrent(),
            }
            : undefined,
        })),
      );
    }
    reconcileRows(accounts, vaultUnlocked);

    // Inline Switch Preflight Confirmation Card
    if (preflight) {
      const selectedId = preflight.target.id;
      const switchBusyKind = busyAction === "switch:force"
        ? "force"
        : busyAction === "switch:wait"
          ? "wait"
          : busyAction === "switch:confirm"
            ? "confirm"
            : null;
      const bodyEl = buildPreflightBody(doc, ctx, preflight, {
        disposers: renderDisposers,
        busyKind: switchBusyKind,
        error: switchError,
        showBack: false,
        hideVaultLockedNotice: Boolean(state && !vaultUnlocked),
        onConfirm: () => void handleConfirmSwitch(selectedId, false),
        onForceConfirm: () => void handleConfirmSwitch(selectedId, false, true),
        onWaitUntilIdle: () => void handleConfirmSwitch(selectedId, true),
        onRelogin: () => void handleBeginAdd(selectedId),
        onCancel: () => {
          if (blocked()) return;
          cancelPreflight();
          render();
        },
      });
      afterRows.append(
        track(kit.createCard({
          title: "确认切换账号",
          description: "请先确认以下状态后再切换。",
          body: bodyEl,
        })),
      );
    }

    // Bottom Toolbar
    const toolbar = createNode(doc, "div", "ekdp-acc-toolbar");
    if (state?.signedIn) {
      toolbar.append(
        track(kit.createButton({
          label: busyAction === "save-current"
            ? "保存中…"
            : currentAlreadySaved
              ? "更新当前账号"
              : "保存当前账号",
          variant: "secondary",
          size: "sm",
          disabled: !vaultUnlocked || blocked(),
          loading: busyAction === "save-current",
          onClick: () => void handleSaveCurrent(),
        })),
      );
    }
    toolbar.append(
      track(kit.createButton({
        label: busyAction === "begin-add" ? "准备中…" : "添加账号",
        variant: "secondary",
        size: "sm",
        disabled: !vaultUnlocked || blocked(),
        loading: busyAction === "begin-add",
        onClick: () => void handleBeginAdd(),
      })),
    );
    if (state?.cliRunning) {
      const cliNote = createNode(doc, "span", "ekdp-acc-note", "检测到本机正在运行 kimi 命令行，切换账号会同步生效。");
      toolbar.append(cliNote);
    }
    afterRows.append(toolbar);
  }

  function renderRow(row, account, vaultUnlocked, disposers) {
    let focusRenameInput;
    const track = el => {
      if (typeof el.dispose === "function") disposers.push(el);
      return el;
    };
    const needsRelogin = account.status === "relogin_required";
    const isRenaming = renamingId === account.id;
    row.replaceChildren();
    row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
    row.dataset.ekdpAccId = account.id;
    row.dataset.ekdpAccCurrent = account.current ? "true" : "false";

    const main = createNode(doc, "div", "ekdp-acc-main ekdp-p-row");
    main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));

    const info = createNode(doc, "div", "ekdp-acc-info ekdp-p-col");

    if (isRenaming) {
      const form = createNode(doc, "form", "ekdp-acc-inline-form");
      const onFormSubmit = (event) => {
        event.preventDefault();
        void handleRenameSubmit(account.id);
      };
      form.addEventListener("submit", onFormSubmit);
      disposers.push(() => form.removeEventListener("submit", onFormSubmit));
      const input = track(kit.createInput({
        value: renameText,
        placeholder: "输入账号名称（最多 80 字）",
        ariaLabel: "重命名账号",
        onInput: (val) => {
          renameText = val;
        },
      }));
      input.maxLength = MAX_LABEL_LENGTH;
      const onRenameKeyDown = (event) => {
        if (event.key === "Escape" && !event.isComposing && !editComposing && !blocked()) {
          event.preventDefault();
          event.stopPropagation();
          cancelRename();
          render();
        }
      };
      input.addEventListener("keydown", onRenameKeyDown);
      disposers.push(() => input.removeEventListener("keydown", onRenameKeyDown));
      focusRenameInput = input;

      const saveBtn = track(kit.createButton({
        label: busyAction === `rename:${account.id}` ? "保存中…" : "保存",
        variant: "primary",
        size: "sm",
        type: "submit",
        disabled: blocked(),
        loading: busyAction === `rename:${account.id}`,
      }));
      const cancelBtn = track(kit.createButton({
        label: "取消",
        variant: "secondary",
        size: "sm",
        disabled: blocked(),
        onClick: () => {
          cancelRename();
          render();
        },
      }));
      const startComposition = () => { editComposing = true; };
      const endComposition = () => { editComposing = false; };
      input.addEventListener("compositionstart", startComposition);
      input.addEventListener("compositionend", endComposition);
      disposers.push(() => {
        input.removeEventListener("compositionstart", startComposition);
        input.removeEventListener("compositionend", endComposition);
      });
      form.append(input, saveBtn, cancelBtn);
      info.append(form);
    } else {
      const titleLine = createNode(doc, "div", "ekdp-acc-title-line ekdp-p-wrap");
      const nameEl = createNode(doc, "span", "ekdp-acc-name");
      nameEl.title = account.label || account.nickname || account.userId;
      nameEl.textContent = account.label || account.nickname || account.userId;
      titleLine.append(nameEl);

      if (account.plan) {
        titleLine.append(track(kit.createBadge({ label: account.plan, tone: "neutral" })));
      }
      if (account.current) {
        titleLine.append(track(kit.createBadge({ label: "✓ 当前", tone: "success" })));
      }
      if (needsRelogin) {
        titleLine.append(track(kit.createBadge({ label: "需重新登录", tone: "warning" })));
      }
      info.append(titleLine, createQuotaNode(doc, account));
    }

    main.append(info);
    row.append(main);

    if (!isRenaming) {
      const actions = createNode(doc, "div", "ekdp-acc-row-actions");
      if (!account.current) {
        if (needsRelogin) {
          actions.append(
            track(kit.createButton({
              label: busyAction === `relogin:${account.id}` ? "准备中…" : "重新登录",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || blocked(),
              loading: busyAction === `relogin:${account.id}`,
              onClick: () => void handleBeginAdd(account.id),
            })),
          );
        } else {
          actions.append(
            track(kit.createButton({
              label: busyAction === `switch:${account.id}` ? "切换中…" : "切换",
              variant: "primary",
              size: "sm",
              disabled: !vaultUnlocked || blocked(),
              loading: busyAction === `switch:${account.id}`,
              onClick: () => void handleOpenSwitch(account),
            })),
          );
        }
      }
      actions.append(
        track(kit.createButton({
          label: "重命名",
          variant: "ghost",
          size: "sm",
          disabled: blocked(),
          onClick: () => {
            editComposing = false;
            renamingId = account.id;
            renameText = account.label || account.nickname || "";
            render();
          },
        })),
        track(kit.createButton({
          label: "删除",
          variant: "ghost",
          size: "sm",
          disabled: !vaultUnlocked || blocked(),
          onClick: () => handleOpenDelete(account),
        })),
      );
      row.append(actions);
    }

    return focusRenameInput;
  }

  function reconcileRows(accounts, vaultUnlocked) {
    const visible = !loading && accounts.length > 0;
    listWrap.hidden = !visible;
    const ids = new Set(accounts.map(account => account.id));
    for (const [id, item] of rows) {
      if (ids.has(id)) continue;
      flushDisposers(item.disposers);
      item.wrapper.remove();
      rows.delete(id);
    }
    if (!visible) return;
    let focus;
    for (const account of accounts) {
      let item = rows.get(account.id);
      if (!item) {
        const wrapper = createNode(doc, "li", "ekdp-kit-list-item");
        const row = createNode(doc, "div", "ekdp-acc-row");
        wrapper.append(row);
        listEl.append(wrapper);
        item = { wrapper, row, disposers: [] };
        rows.set(account.id, item);
      }
      const editing = account.id === renamingId;
      if (item.editing && editing) {
        for (const button of item.row.querySelectorAll("button")) button.disabled = blocked();
        continue;
      }
      const digest = JSON.stringify([account, busyAction, blocked(), vaultUnlocked]);
      if (!editing && !item.editing && item.digest === digest) continue;
      item.editing = editing;
      item.digest = digest;
      flushDisposers(item.disposers);
      focus = renderRow(item.row, account, vaultUnlocked, item.disposers) || focus;
    }
    // Moving the editing row, even within the same list, interrupts an IME composition.
    if (!renamingId) {
      let anchor = listEl.firstElementChild;
      for (const account of accounts) {
        const wrapper = rows.get(account.id).wrapper;
        if (wrapper === anchor) anchor = anchor.nextElementSibling;
        else if (anchor) listEl.insertBefore(wrapper, anchor);
        else listEl.append(wrapper);
      }
    }
    if (focus) {
      focus.focus();
      focus.setSelectionRange?.(focus.value.length, focus.value.length);
    }
  }

  const stopTransactions = transactions.subscribe(render);
  const stopAccounts = sharedAccounts.watch(doc, (snapshot, event) => {
    state = snapshot.state;
    loadError = snapshot.error;
    loading = snapshot.loading;
    if (renamingId && !state?.accounts?.some(item => item.id === renamingId)) cancelRename();
    if (preflightId && !state?.accounts?.some(item => item.id === preflightId)) cancelPreflight();
    if (event?.type === "account.switched" && event.refreshAuth) {
      error = null;
      notice = "已完成账号切换。";
      backupWarning = event.backupCleanupWarning || null;
    } else if (event?.type === "account.switch_failed" && event.error) {
      error = String(event.error);
    } else if (event?.type === "account.switch_cancelled") {
      notice = "已取消排队。";
    } else if (event?.type === "add.completed") {
      notice = `已保存账号「${event.account.label || event.account.nickname}」。`;
    }
    render();
  });

  return function disposeManager() {
    if (disposed) return;
    disposed = true;
    clearPreflightAbort();
    lifecycle.abort();
    stopAccounts();
    stopTransactions();
    guide.dispose();
    relaySettings.dispose();
    deleteModal?.dispose();
    for (const item of rows.values()) flushDisposers(item.disposers);
    rows.clear();
    flushDisposers(renderDisposers);
    stopTheme();
    root.remove();
    releaseStyle();
  };
}
