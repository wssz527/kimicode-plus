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

function createAccountState(ctx, transactions, refreshQuotas) {
  const listeners = new Map();
  const lifecycle = new AbortController();
  let state;
  let error;
  let loading = true;
  let sequence = 0;
  let currentRead;
  let autoQuotaFetched = false;
  let addFlowTimer;
  let addFlowPolling = false;
  let addFlowRequest;
  let disposed = false;

  function publish(event) {
    for (const { listener } of listeners.values()) listener({ state, error, loading }, event);
  }

  function clearTimer() {
    clearTimeout(addFlowTimer);
    addFlowTimer = undefined;
  }

  function syncPolling() {
    if (disposed || ![...listeners.values()].some(({ doc }) => doc?.visibilityState !== "hidden") || !state?.addFlow?.active) {
      clearTimer();
      return;
    }
    if (addFlowTimer !== undefined || addFlowPolling) return;
    addFlowTimer = setTimeout(async () => {
      addFlowTimer = undefined;
      if (disposed || !listeners.size || !state?.addFlow?.active) return;
      addFlowPolling = true;
      try {
        if (!transactions.active) {
          const result = await detectCompletedAdd();
          if (!disposed && result?.completed && result.account) {
            state = { ...state, addFlow: null };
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
    if (autoQuotaFetched || !state?.vaultUnlocked) return;
    const needsRefresh = state.accounts?.some(account => {
      if (account.current || account.status === "relogin_required") return false;
      const checked = Date.parse(account.quota?.checkedAt);
      return !Number.isFinite(checked) || Date.now() - checked > AUTO_QUOTA_STALE_MS;
    });
    if (!needsRefresh) return;
    autoQuotaFetched = true;
    void refreshQuotas().then(() => {
      if (!disposed && listeners.size) return load();
    }).catch(() => {});
  }

  function load() {
    if (disposed) return Promise.resolve();
    const requestId = ++sequence;
    const read = readAccounts(ctx.core, lifecycle.signal).then(next => {
      if (disposed || requestId !== sequence) return;
      state = next;
      error = undefined;
      if (listeners.size) maybeRefreshQuotas();
    }).catch(cause => {
      if (!disposed && requestId === sequence) error = formatError(cause);
    }).finally(() => {
      if (disposed || requestId !== sequence) return;
      currentRead = undefined;
      loading = false;
      syncPolling();
      publish();
    });
    currentRead = read;
    return read;
  }

  const onAccounts = event => {
    if (event?.type === "account.switched" && event.refreshAuth) dispatchAccountSwitched(event);
    if (!listeners.size) return;
    publish(event);
    void load();
  };
  let events;
  try { events = ctx.events?.on?.("accounts", onAccounts); } catch { /* Host event bridge unavailable. */ }

  return {
    load,
    detectCompletedAdd,
    async cancelAdd() {
      await addFlowRequest?.catch(() => {});
      return ctx.core.request("accounts.completeAdd", { cancel: true });
    },
    watch(doc, listener) {
      const onVisibility = () => {
        syncPolling();
        if (doc.visibilityState !== "hidden" && !currentRead) void load();
      };
      const first = listeners.size === 0;
      listeners.set(listener, { doc, listener });
      doc?.addEventListener?.("visibilitychange", onVisibility);
      listener({ state, error, loading });
      if (first && !currentRead) void load();
      syncPolling();
      return () => {
        doc?.removeEventListener?.("visibilitychange", onVisibility);
        listeners.delete(listener);
        syncPolling();
      };
    },
    dispose() {
      disposed = true;
      lifecycle.abort();
      clearTimer();
      events?.dispose?.();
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
    const refreshQuotas = () => {
      refreshing ??= Promise.resolve().then(() => ctx.core.request("accounts.refreshQuotas", {})).finally(() => { refreshing = undefined; });
      return refreshing;
    };
    const accounts = createAccountState(ctx, transactions, refreshQuotas);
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
