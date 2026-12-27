import { AUTO_QUOTA_STALE_MS } from "../model/quota.js";
import { dispatchAccountSwitched, formatError, readAccounts } from "../services/accounts.js";
import { createStyleRegistry } from "../ui/common.js";
import { createQuickSwitchController } from "./quick-switch.js";
import { createRelayController } from "./relay.js";

const sharedKey = Symbol.for("kimicode-plus.accounts.shared.v1");
const sharedByCore = globalThis[sharedKey] ??= new WeakMap();
const ADD_FLOW_POLL_MS = 2500;

function createTransactions() {
  const listeners = new Set();
  let transaction;
  function publish() {
    for (const listener of listeners) listener();
  }
  return {
    get active() { return transaction?.name; },
    acquire(name) {
      if (transaction) return undefined;
      const token = { name };
      transaction = token;
      publish();
      return () => {
        if (transaction !== token) return;
        transaction = undefined;
        publish();
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function createAccountState(ctx, transactions, refreshQuotas, bindRefreshSettled) {
  const listeners = new Map();
  let state;
  let error;
  let loading = true;
  let sequence = 0;
  let readAbort;
  let currentRead;
  let autoQuotaInFlight = false;
  let autoQuotaRetryAfter = 0;
  let lastAutoQuotaSignature = "";
  let addFlowTimer;
  let addFlowPolling = false;
  let addFlowRequest;
  let addFlowCancelCount = 0;
  let cancellingAdd = 0;
  let disposed = false;

  function hasVisibleListener() {
    for (const { doc } of listeners.values()) {
      if (doc?.visibilityState !== "hidden") return true;
    }
    return false;
  }

  function accountSignature(next) {
    if (!next?.vaultUnlocked || !Array.isArray(next.accounts)) return "";
    const ids = next.accounts
      .filter(account => account && account.status !== "relogin_required")
      .map(account => String(account.id ?? account.userId ?? ""))
      .sort();
    return JSON.stringify([next.currentAccountId ?? "", ...ids]);
  }

  function shouldResetAutoQuota(event) {
    const type = event?.type;
    if (typeof type !== "string" || !type) return false;
    if (type.endsWith("_failed") || type.endsWith(".failed") || type.endsWith("_error") || type.endsWith(".error")) return false;
    if (type.startsWith("quota.") || type.startsWith("quotas.")) return false;
    return type === "account.switched"
      || type === "account.added"
      || type === "account.saved"
      || type === "account.relogged"
      || type === "add.completed"
      || type === "vault.unlocked";
  }

  function resetAutoQuota() {
    autoQuotaRetryAfter = 0;
    lastAutoQuotaSignature = "";
  }

  function invalidatePendingRead() {
    ++sequence;
    readAbort?.abort();
    readAbort = undefined;
    currentRead = undefined;
  }

  bindRefreshSettled?.(ok => {
    if (disposed || !lastAutoQuotaSignature) return;
    if (ok || !autoQuotaInFlight) {
      autoQuotaRetryAfter = Date.now() + AUTO_QUOTA_STALE_MS;
      if (state && !autoQuotaInFlight) lastAutoQuotaSignature = accountSignature(state);
    }
  });

  function publish(event) {
    for (const { listener } of listeners.values()) listener({ state, error, loading }, event);
  }

  function clearTimer() {
    clearTimeout(addFlowTimer);
    addFlowTimer = undefined;
  }

  function syncPolling() {
    if (disposed || cancellingAdd > 0 || !hasVisibleListener() || !state?.addFlow?.active) {
      clearTimer();
      return;
    }
    if (addFlowTimer !== undefined || addFlowPolling) return;
    addFlowTimer = setTimeout(async () => {
      addFlowTimer = undefined;
      if (disposed || cancellingAdd > 0 || !hasVisibleListener() || !state?.addFlow?.active) return;
      const pollEpoch = addFlowCancelCount;
      addFlowPolling = true;
      try {
        if (!transactions.active) {
          const result = await detectCompletedAdd();
          if (!disposed && pollEpoch === addFlowCancelCount && state?.addFlow?.active && result?.completed && result.account) {
            resetAutoQuota();
            state = { ...state, addFlow: null };
            loading = false;
            invalidatePendingRead();
            publish({ type: "add.completed", account: result.account });
            if (listeners.size) await load();
          }
        }
      } catch {
        // The login can still be in progress.
      } finally {
        addFlowPolling = false;
        syncPolling();
      }
    }, ADD_FLOW_POLL_MS);
  }

  function detectCompletedAdd() {
    addFlowRequest ??= Promise.resolve().then(() => ctx.core.request("accounts.completeAdd", {})).finally(() => { addFlowRequest = undefined; });
    return addFlowRequest;
  }

  function maybeRefreshQuotas() {
    if (autoQuotaInFlight || !hasVisibleListener() || !state?.vaultUnlocked) return;
    const now = Date.now();
    const sig = accountSignature(state);
    if (sig === lastAutoQuotaSignature && now < autoQuotaRetryAfter) return;
    const needsRefresh = Array.isArray(state.accounts) && state.accounts.some(account => {
      if (!account || account.status === "relogin_required") return false;
      const checkedAt = account.quota?.checkedAt;
      if (typeof checkedAt !== "string" || !checkedAt.trim()) return true;
      const checked = Date.parse(checkedAt);
      return !Number.isFinite(checked) || checked > now || now - checked > AUTO_QUOTA_STALE_MS;
    });
    if (!needsRefresh) return;
    autoQuotaInFlight = true;
    lastAutoQuotaSignature = sig;
    autoQuotaRetryAfter = now + AUTO_QUOTA_STALE_MS;
    void refreshQuotas().then(() => {
      autoQuotaInFlight = false;
      if (!disposed && hasVisibleListener()) return load({ allowAutoQuota: false });
    }).catch(() => {
      autoQuotaInFlight = false;
      autoQuotaRetryAfter = Date.now() + AUTO_QUOTA_STALE_MS;
    });
  }

  function load({ allowAutoQuota = true } = {}) {
    if (disposed) return Promise.resolve();
    const requestId = ++sequence;
    readAbort?.abort();
    const controller = new AbortController();
    readAbort = controller;
    const read = readAccounts(ctx.core, controller.signal).then(next => {
      if (disposed || requestId !== sequence) return;
      state = next;
      error = undefined;
      if (allowAutoQuota && hasVisibleListener()) maybeRefreshQuotas();
    }).catch(cause => {
      if (!disposed && requestId === sequence) error = formatError(cause);
    }).finally(() => {
      if (disposed || requestId !== sequence) return;
      if (readAbort === controller) readAbort = undefined;
      currentRead = undefined;
      loading = false;
      syncPolling();
      publish();
    });
    currentRead = read;
    return read;
  }

  const onAccounts = event => {
    if (disposed) return;
    if (event?.type === "account.switched" && event.refreshAuth) dispatchAccountSwitched(event);
    if (shouldResetAutoQuota(event)) resetAutoQuota();
    if (!listeners.size) {
      invalidatePendingRead();
      if (event?.type !== "account.switch_failed") {
        state = undefined;
        error = undefined;
        loading = true;
      }
      return;
    }
    publish(event);
    if (listeners.size) void load();
    else {
      invalidatePendingRead();
      if (event?.type !== "account.switch_failed") {
        state = undefined;
        error = undefined;
        loading = true;
      }
    }
  };
  let events;
  try { events = ctx.events?.on?.("accounts", onAccounts); } catch { /* Host event bridge unavailable. */ }

  return {
    load,
    detectCompletedAdd,
    async cancelAdd() {
      cancellingAdd += 1;
      addFlowCancelCount += 1;
      clearTimer();
      try {
        await addFlowRequest?.catch(() => {});
        const result = await ctx.core.request("accounts.completeAdd", { cancel: true });
        if (!disposed && state?.addFlow?.active) {
          state = { ...state, addFlow: null };
          loading = false;
          invalidatePendingRead();
        }
        return result;
      } finally {
        cancellingAdd -= 1;
        syncPolling();
      }
    },
    watch(doc, listener) {
      if (disposed) return () => {};
      const previous = listeners.get(listener);
      previous?.doc?.removeEventListener?.("visibilitychange", previous.onVisibility);
      const onVisibility = () => {
        if (disposed || !listeners.has(listener)) return;
        syncPolling();
        if (doc?.visibilityState !== "hidden" && !currentRead) void load();
      };
      const first = listeners.size === 0;
      const hadVisible = hasVisibleListener();
      listeners.set(listener, { doc, listener, onVisibility });
      doc?.addEventListener?.("visibilitychange", onVisibility);
      listener({ state, error, loading });
      if ((first || (!hadVisible && doc?.visibilityState !== "hidden")) && !currentRead) void load();
      syncPolling();
      return () => {
        doc?.removeEventListener?.("visibilitychange", onVisibility);
        if (listeners.get(listener)?.onVisibility === onVisibility) listeners.delete(listener);
        syncPolling();
      };
    },
    dispose() {
      disposed = true;
      invalidatePendingRead();
      clearTimer();
      events?.dispose?.();
      for (const { doc, onVisibility } of listeners.values()) {
        doc?.removeEventListener?.("visibilitychange", onVisibility);
      }
      listeners.clear();
    },
  };
}

export function acquireAccounts(ctx) {
  let scope = sharedByCore.get(ctx.core);
  if (!scope) {
    const styles = createStyleRegistry();
    const transactions = createTransactions();
    let refreshing;
    let onRefreshSettled;
    const refreshQuotas = () => {
      refreshing ??= Promise.resolve()
        .then(() => ctx.core.request("accounts.refreshQuotas", {}))
        .then(result => {
          onRefreshSettled?.(true);
          return result;
        }, cause => {
          onRefreshSettled?.(false);
          throw cause;
        })
        .finally(() => { refreshing = undefined; });
      return refreshing;
    };
    const accounts = createAccountState(ctx, transactions, refreshQuotas, handler => { onRefreshSettled = handler; });
    const quickSwitch = createQuickSwitchController(ctx, styles, transactions, refreshQuotas);
    const relay = createRelayController(ctx, styles, transactions, refreshQuotas);
    scope = { refs: 0, accounts, styles, transactions, refreshQuotas, quickSwitch, relay, menuCache: { accounts: [] } };
    sharedByCore.set(ctx.core, scope);
  }
  scope.refs += 1;
  let released = false;
  return {
    ...scope,
    release() {
      if (released) return;
      released = true;
      if (--scope.refs !== 0) return;
      sharedByCore.delete(ctx.core);
      scope.quickSwitch.dispose();
      scope.relay.dispose();
      scope.accounts.dispose();
      scope.styles.disposeAll();
    },
  };
}
