import { bindTheme, buildPreflightBody, createAvatarEl, createNode, createQuotaNode, createVaultLockedNotice, flushDisposers } from "../ui/common.js";
import {
  buildSwitchBindingParams,
  dispatchAccountSwitched,
  formatError,
  isConfirmationStaleError,
  preflightAccount,
  readAccounts,
  mountFloating,
} from "../services/accounts.js";

export function createQuickSwitchController(ctx, styles, transactions, refreshQuotas) {
  let activeClose = null;

  function closeCurrent() {
    const close = activeClose;
    activeClose = null;
    if (typeof close === "function") close();
  }

  function open(args) {
    closeCurrent();
    const targetId = typeof args === "string"
      ? args.trim()
      : args && typeof args === "object"
        ? (typeof args.targetId === "string" ? args.targetId.trim() : typeof args.id === "string" ? args.id.trim() : "")
        : "";

    let disposed = false;
    let floatingHandle = null;
    let modal = null;
    let releaseStyle = null;
    let stopTheme;
    let eventHandle = null;
    const bodyDisposers = [];

    let viewMode = targetId ? "preflight" : "picker";
    let loading = true;
    let state = null;
    let preflight = null;
    let busyKind = null;
    let error = null;
    let notice = null;
    let backupWarning = null;
    const openedDirectly = Boolean(targetId);
    let selectedId = targetId;
    let generation = 0;
    let readAbort;

    const isCurrent = token => !disposed && activeClose === finishClose && generation === token;
    function advance() {
      readAbort?.abort();
      readAbort = new AbortController();
      return ++generation;
    }

    const finishClose = () => {
      if (disposed) return;
      disposed = true;
      ++generation;
      readAbort?.abort();
      if (activeClose === finishClose) activeClose = null;
      const currentFloating = floatingHandle;
      floatingHandle = null;
      currentFloating?.dispose?.();
    };
    activeClose = finishClose;

    const mountContent = (containerEl) => {
      const doc = containerEl?.ownerDocument || globalThis.document;
      if (!doc) return;
      const kit = ctx.ui.kit;
      if (containerEl) {
        containerEl.classList?.add("ekdp-acc-floating-host");
        releaseStyle = styles.acquire(containerEl);
      } else {
        releaseStyle = styles.acquire(doc.documentElement);
      }

      const contentRoot = createNode(doc, "div", "ekdp-acc-root ekdp-acc-modal-content");
      contentRoot.dataset.ekdpAccQuickSwitch = "true";
      stopTheme = bindTheme(ctx, contentRoot);

      const track = (el) => {
        if (el && typeof el.dispose === "function") bodyDisposers.push(() => el.dispose());
        return el;
      };

      async function loadPicker({ preserveError = false } = {}) {
        if (disposed || busyKind) return;
        const token = advance();
        viewMode = "picker";
        selectedId = "";
        preflight = null;
        loading = true;
        if (!preserveError) error = null;
        renderBody();
        try {
          const next = await readAccounts(ctx.core, readAbort.signal);
          if (isCurrent(token)) state = next;
        } catch (cause) {
          if (isCurrent(token)) error = formatError(cause);
        } finally {
          if (isCurrent(token)) {
            loading = false;
            renderBody();
          }
        }
      }

      async function loadPreflight(id, { preserveError = false } = {}) {
        if (disposed || busyKind || !id) return;
        const token = advance();
        selectedId = id;
        viewMode = "preflight";
        loading = true;
        preflight = null;
        if (!preserveError) error = null;
        renderBody();
        try {
          const result = await preflightAccount(ctx.core, id, { signal: readAbort.signal });
          if (isCurrent(token) && selectedId === id) preflight = result;
        } catch (cause) {
          if (isCurrent(token)) error = formatError(cause);
        } finally {
          if (isCurrent(token)) {
            loading = false;
            renderBody();
          }
        }
      }

      async function perform(kind, work) {
        if (busyKind || disposed) return;
        const release = transactions.acquire(`quick:${kind}`);
        if (!release) {
          error = "另一项账号操作正在进行，请稍后重试。";
          renderBody();
          return;
        }
        const token = advance();
        busyKind = kind;
        loading = false;
        error = null;
        renderBody();
        let next;
        try {
          next = await work(() => isCurrent(token));
        } catch (cause) {
          if (isCurrent(token)) {
            error = formatError(cause);
            if (isConfirmationStaleError(cause) && viewMode === "preflight" && selectedId) {
              next = "refresh-preflight";
            }
          }
        } finally {
          release();
          if (isCurrent(token)) {
            busyKind = null;
            if (next === "picker") void loadPicker();
            else if (next === "refresh-preflight") void loadPreflight(selectedId, { preserveError: true });
            else if (next === "close") finishClose();
            else renderBody();
          }
        }
      }

      function runSwitch(id, waitUntilIdle, force = false, pending = false) {
        if (pending ? viewMode !== "picker" || state?.pendingSwitch?.targetId !== id
          : viewMode !== "preflight" || loading || selectedId !== id || preflight?.target?.id !== id) return;
        return perform(force ? "force" : waitUntilIdle ? "wait" : "confirm", async current => {
          const payload = { id };
          if (force) payload.force = true;
          else if (waitUntilIdle) payload.waitUntilIdle = true;
          if (force) payload.confirmForce = true;
          if (!pending && preflight) {
            Object.assign(payload, buildSwitchBindingParams(preflight, state, { includeWhenMissing: force }));
          }
          const result = await ctx.core.request("accounts.switch", payload);
          if (!current()) return;
          if (result?.switched && (!result.account || result.account.id === id)) {
            dispatchAccountSwitched();
            backupWarning = result.backupCleanupWarning;
            const account = result.account || preflight?.target;
            notice = `当前账号「${account?.label || account?.nickname || state?.pendingSwitch?.targetLabel || id}」。可回到原会话继续任务。`;
            viewMode = "result";
          } else if (result?.queued && result.pendingSwitch?.targetId === id) {
            notice = `已加入切号队列：待空闲后自动切换到「${result.pendingSwitch.targetLabel || id}」。`;
            return "picker";
          } else {
            throw new Error("切号结果未确认，请在账号管理中核对当前账号。");
          }
        });
      }

      const runCancelPending = () => perform("cancel-pending", async current => {
        await ctx.core.request("accounts.cancelPending", {});
        if (!current()) return;
        notice = "已取消排队切号。";
        return "picker";
      });

      const runRefreshQuotas = () => perform("refresh", async current => {
        await refreshQuotas();
        if (!current()) return;
        notice = "已刷新账号周期额度。";
        return "picker";
      });

      const runSaveCurrent = () => perform("save", async current => {
        const saved = await ctx.core.request("accounts.saveCurrent", {});
        if (!current()) return;
        notice = `已保存当前账号「${saved?.label || saved?.nickname || "Kimi 账号"}」。`;
        return "picker";
      });

      const runRelogin = id => perform("relogin", async current => {
        await ctx.core.request("accounts.beginAdd", { reloginAccountId: id });
        if (!current()) return;
        await ctx.ui.openSettings?.("account").catch(() => {});
        return "close";
      });

      function renderBody() {
        if (disposed) return;
        flushDisposers(bodyDisposers);
        contentRoot.replaceChildren();

        if (viewMode === "result") {
          const ok = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
          ok.setAttribute("role", "status");
          ok.textContent = notice;
          const warn = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--warning");
          warn.setAttribute("role", "status");
          warn.textContent = backupWarning;
          const foot = createNode(doc, "div", "ekdp-acc-footer-actions");
          foot.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose(),
            })),
          );
          contentRoot.append(ok);
          if (backupWarning) contentRoot.append(warn);
          contentRoot.append(foot);
          return;
        }

        if (loading) {
          contentRoot.append(
            track(kit.createLoadingState({
              label: viewMode === "preflight" ? "正在核对目标账号与运行中的会话…" : "正在读取已保存账号…",
            })),
          );
          if (viewMode === "preflight" && !openedDirectly) {
            contentRoot.append(track(kit.createButton({ label: "返回列表", size: "sm", onClick: () => void loadPicker() })));
          }
          return;
        }

        if (viewMode === "preflight") {
          if (preflight) {
            const confirmedId = preflight.target.id;
            contentRoot.append(
              buildPreflightBody(doc, ctx, preflight, {
                disposers: bodyDisposers,
                busyKind,
                error,
                showBack: !openedDirectly,
                onBack: () => void loadPicker(),
                onConfirm: () => void runSwitch(confirmedId, false),
                onForceConfirm: () => void runSwitch(confirmedId, false, true),
                onWaitUntilIdle: () => void runSwitch(confirmedId, true),
                onRelogin: () => { if (selectedId === confirmedId) void runRelogin(confirmedId); },
                onCancel: () => finishClose(),
              }),
            );
            return;
          }

          const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
          errEl.setAttribute("role", "alert");
          errEl.textContent = error || "无法读取目标账号预检信息。";
          const foot = createNode(doc, "div", "ekdp-acc-footer-actions");
          if (!openedDirectly) {
            foot.append(
              track(kit.createButton({
                label: "返回列表",
                variant: "secondary",
                size: "sm",
                onClick: () => void loadPicker(),
              })),
            );
          }
          foot.append(
            track(kit.createButton({
              label: "关闭",
              variant: "primary",
              size: "sm",
              onClick: () => finishClose(),
            })),
          );
          contentRoot.append(errEl, foot);
          return;
        }

        // Picker view
        if (error) {
          const errEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--danger");
          errEl.setAttribute("role", "alert");
          errEl.textContent = error;
          contentRoot.append(errEl);
        }
        if (notice) {
          const okEl = createNode(doc, "p", "ekdp-acc-alert ekdp-acc-alert--success");
          okEl.setAttribute("role", "status");
          okEl.textContent = notice;
          contentRoot.append(okEl);
        }

        const vaultUnlocked = state?.vaultUnlocked === true;
        const accounts = Array.isArray(state?.accounts) ? state.accounts : [];

        if (state && !vaultUnlocked) {
          contentRoot.append(createVaultLockedNotice(doc, kit, ctx, track, {
            compact: true,
            onAfterNavigate: () => finishClose(),
          }));
        }

        if (state?.pendingSwitch) {
          const pending = state.pendingSwitch;
          const busyCount = Array.isArray(pending.busySessionIds) && pending.busySessionIds.length > 0
            ? pending.busySessionIds.length
            : 1;
          const banner = createNode(doc, "div", "ekdp-acc-banner ekdp-acc-banner--pending");
          banner.setAttribute("role", "status");
          const copy = createNode(doc, "div", "ekdp-acc-banner-copy ekdp-p-col");
          const title = createNode(doc, "div", "ekdp-acc-banner-title", `排队切号：「${pending.targetLabel || pending.targetId}」`);
          const desc = createNode(doc, "div", "ekdp-acc-banner-desc", `等待 ${busyCount} 个忙碌会话空闲后自动切换。`);
          copy.append(title, desc);
          const acts = createNode(doc, "div", "ekdp-acc-banner-actions");
          acts.append(
            track(kit.createButton({
              label: busyKind === "force" ? "切换中…" : "立即切换",
              variant: "primary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "force",
              onClick: () => void runSwitch(pending.targetId, false, true, true),
            })),
            track(kit.createButton({
              label: busyKind === "cancel-pending" ? "取消中…" : "取消排队",
              variant: "secondary",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "cancel-pending",
              onClick: () => void runCancelPending(),
            })),
          );
          banner.append(copy, acts);
          contentRoot.append(banner);
        }

        if (accounts.length === 0) {
          contentRoot.append(
            track(kit.createEmptyState({
              title: "暂未保存可切换账号",
              description: state?.signedIn
                ? `当前已登录「${state.currentProfile?.nickname || "Kimi 账号"}」，先保存当前账号即可开始管理多个账号。`
                : "请先在官方「账户」设置页登录并保存账号。",
              action: state?.signedIn && vaultUnlocked
                ? {
                  label: busyKind === "save" ? "保存中…" : "保存当前账号",
                  variant: "primary",
                  size: "sm",
                  disabled: Boolean(busyKind),
                  loading: busyKind === "save",
                  onClick: () => void runSaveCurrent(),
                }
                : undefined,
            })),
          );
        } else {
          const listWrap = createNode(doc, "div", "ekdp-acc-modal-list-wrap");
          listWrap.append(
            track(kit.createList({
              items: accounts,
              emptyText: "暂未保存账号",
              renderItem: (account) => {
                const needsRelogin = account.status === "relogin_required";
                const row = doc.createElement("div");
                row.className = `ekdp-acc-row${account.current ? " is-current" : ""}`;
                const main = createNode(doc, "div", "ekdp-acc-main ekdp-p-row");
                main.append(createAvatarEl(doc, account.label || account.nickname, account.avatar));
                const info = createNode(doc, "div", "ekdp-acc-info ekdp-p-col");
                const titleLine = createNode(doc, "div", "ekdp-acc-title-line ekdp-p-wrap");
                const nameEl = createNode(doc, "span", "ekdp-acc-name", account.label || account.nickname || account.userId);
                titleLine.append(nameEl);
                if (account.plan) {
                  titleLine.append(track(kit.createBadge({ label: account.plan, tone: "neutral" })));
                }
                if (account.current) {
                  titleLine.append(track(kit.createBadge({ label: "✓ 当前", tone: "success" })));
                }
                if (needsRelogin) {
                  titleLine.append(track(kit.createBadge({ label: "需重登", tone: "warning" })));
                }
                info.append(titleLine, createQuotaNode(doc, account));
                main.append(info);
                row.append(main);

                const actions = createNode(doc, "div", "ekdp-acc-row-actions");
                if (account.current) {
                  actions.append(
                    track(kit.createButton({
                      label: "当前账号",
                      variant: "ghost",
                      size: "sm",
                      disabled: true,
                    })),
                  );
                } else if (needsRelogin) {
                  actions.append(
                    track(kit.createButton({
                      label: "重新登录",
                      variant: "secondary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void runRelogin(account.id),
                    })),
                  );
                } else {
                  actions.append(
                    track(kit.createButton({
                      label: "切换",
                      variant: "primary",
                      size: "sm",
                      disabled: !vaultUnlocked || Boolean(busyKind),
                      onClick: () => void loadPreflight(account.id),
                    })),
                  );
                }
                row.append(actions);
                return row;
              },
            })),
          );
          contentRoot.append(listWrap);
        }

        const foot = createNode(doc, "div", "ekdp-acc-footer-actions");
        if (vaultUnlocked && accounts.length > 0) {
          foot.append(
            track(kit.createButton({
              label: busyKind === "refresh" ? "刷新中…" : "刷新额度",
              variant: "ghost",
              size: "sm",
              disabled: Boolean(busyKind),
              loading: busyKind === "refresh",
              onClick: () => void runRefreshQuotas(),
            })),
          );
        }
        if (typeof ctx.ui.openSettings === "function") {
          foot.append(
            track(kit.createButton({
              label: "管理全部账号",
              variant: "secondary",
              size: "sm",
              disabled: Boolean(busyKind),
              onClick: async () => {
                await ctx.ui.openSettings("account").catch(() => {});
                finishClose();
              },
            })),
          );
        }
        foot.append(
          track(kit.createButton({
            label: "关闭",
            variant: "secondary",
            size: "sm",
            disabled: Boolean(busyKind),
            onClick: () => finishClose(),
          })),
        );
        contentRoot.append(foot);
      }

      try {
        eventHandle = ctx.events.on("accounts", (payload) => {
          if (disposed) return;
          const evt = payload && typeof payload === "object" ? payload : null;
          const hasSwitchError = Boolean(evt?.type === "account.switch_failed" && evt.error);
          if (hasSwitchError) {
            error = String(evt.error);
          }
          if (viewMode === "picker" && !busyKind) {
            void loadPicker({ preserveError: hasSwitchError });
          }
        });
      } catch {
        // ignore if event subscription fails
      }

      modal = kit.createModal({
        title: "快速切换账号",
        content: contentRoot,
        ...(containerEl ? { container: containerEl } : {}),
        onClose: () => finishClose(),
      });

      if (targetId) {
        void loadPreflight(targetId);
      } else {
        void loadPicker();
      }
      return () => {
        eventHandle?.dispose?.();
        eventHandle = null;
        flushDisposers(bodyDisposers);
        const dialog = modal;
        modal = null;
        dialog?.dispose?.();
        stopTheme?.();
        stopTheme = undefined;
        releaseStyle?.();
        releaseStyle = null;
      };
    };

    try {
      const view = mountFloating(ctx, () => !disposed && activeClose === finishClose, mountContent, true);
      if (disposed) view.dispose();
      else floatingHandle = view;
    } catch (cause) {
      finishClose();
      ctx.log?.("error", `打开快速切号弹窗失败：${formatError(cause)}`);
    }
  }

  return {
    open,
    dispose: closeCurrent,
  };
}
