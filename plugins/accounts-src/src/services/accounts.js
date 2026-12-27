import { requestWithTimeout } from "../../../build/shared/request.js";
export function isConfirmationStaleError(cause) {
  return Boolean(cause && typeof cause === "object" && (cause.code === "CONFIRMATION_STALE" || cause.status === 409));
}

export function buildSwitchBindingParams(preflight, state, { includeWhenMissing = false } = {}) {
  const out = {};
  const sourcePrincipal = preflight?.sourcePrincipal || state?.sourcePrincipal;
  const bindingEpoch = preflight?.bindingEpoch || state?.bindingEpoch || sourcePrincipal?.bindingEpoch || 0;
  const target = preflight?.target;
  if (!includeWhenMissing && !sourcePrincipal && !bindingEpoch) return out;
  out.expectedSourceUserId = sourcePrincipal?.userId || state?.currentProfile?.userId || "";
  out.expectedSourceWorkspaceId = sourcePrincipal?.workspaceId || state?.currentProfile?.workspaceId || "";
  if (target?.id) out.expectedTargetId = target.id;
  out.expectedTargetUserId = target?.userId || "";
  out.expectedTargetWorkspaceId = target?.workspaceId || "";
  if (bindingEpoch > 0) out.expectedBindingEpoch = bindingEpoch;
  return out;
}

// Only an explicit, impact-free preflight from the core can skip confirmation.
export function evaluateDirectSwitch(result, origin, latest, id) {
  if (result?.canSwitchDirectly !== true || result.canSwitch !== true || result.vaultUnlocked !== true
      || result.requiresLogin || result.modelMayDiffer || result.cliRunning || result.target?.id !== id
      || !Array.isArray(result.busySessions) || result.busySessions.length
      || !Array.isArray(result.impactItems) || result.impactItems.length) return null;
  const epoch = result.bindingEpoch;
  const source = result.sourcePrincipal;
  if (!Number.isSafeInteger(epoch) || epoch <= 0 || !source?.userId || !result.target.userId) return null;
  for (const snapshot of [origin, latest]) {
    const target = snapshot?.accounts?.find(item => item.id === id);
    if (!target || target.current || target.status === "relogin_required" || snapshot.pendingSwitch
        || snapshot.addFlow?.active || !snapshot.vaultUnlocked || snapshot.bindingEpoch !== epoch
        || snapshot.sourcePrincipal?.userId !== source.userId || snapshot.sourcePrincipal.workspaceId !== source.workspaceId
        || target.userId !== result.target.userId || target.workspaceId !== result.target.workspaceId) return null;
  }
  return buildSwitchBindingParams(result, latest);
}

export function formatError(cause) {
  if (!cause) return "操作失败，请稍后重试。";
  if (typeof cause === "string") return cause.trim() || "操作失败，请稍后重试。";
  if (typeof cause === "object") {
    if (typeof cause.message === "string" && cause.message.trim()) return cause.message.trim();
    if (typeof cause.error === "string" && cause.error.trim()) return cause.error.trim();
  }
  return String(cause);
}

export function dispatchAccountSwitched(detail) {
  try {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("ekd:account-switched", detail === undefined ? undefined : { detail }));
    }
  } catch {
    // ignore in non-browser environments
  }
}


const AVATAR_HOSTS = ["kimi.com", "moonshot.cn", "moonshot.ai", "kimiusercontent.com", "moonshotusercontent.com"];
const MAX_AVATAR_DATA_LENGTH = 128 * 1024;

export function isSafeAvatarUrl(value) {
  if (typeof value !== "string" || value.length > MAX_AVATAR_DATA_LENGTH) return false;
  const trimmed = value.trim();
  if (/^data:/i.test(trimmed)) {
    return /^data:image\/(?:png|jpe?g|webp|gif);base64,(?:[A-Z\d+/]{4})*(?:[A-Z\d+/]{2}==|[A-Z\d+/]{3}=)?$/i.test(trimmed)
      && !trimmed.endsWith(",");
  }
  if (!/^https:\/\//i.test(trimmed) || trimmed.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return !url.username && !url.password && !url.port && AVATAR_HOSTS.some(host =>
      url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

export function closeAccountMenu(ctx, doc) {
  try {
    if (typeof ctx.ui?.closeAccountMenu === "function") ctx.ui.closeAccountMenu();
    else if (typeof KeyboardEvent === "function") {
      doc.dispatchEvent?.(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  } catch {
    // The switch picker works independently of the native menu.
  }
}

export function readAction(core, action, params = {}, signal) {
  return requestWithTimeout(core, action, params, { signal });
}

export async function readAccounts(core, signal, params) {
  const state = await readAction(core, "accounts.list", params, signal);
  return state && typeof state === "object" ? state : { vaultUnlocked: false, signedIn: false, accounts: [], cliRunning: false };
}

export async function preflightAccount(core, id, { model, signal } = {}) {
  const result = await readAction(core, "accounts.switchPreflight", model ? { id, activeModel: model } : { id }, signal);
  if (!result?.target || result.target.id !== id) throw new Error("目标账号已变化，请重新核对后再切换。");
  return result;
}

export function mountFloating(ctx, isCurrent, mount, fallback) {
  let handle;
  let release;
  let pending = true;

  const disposeContent = () => {
    const cleanup = release;
    release = undefined;
    cleanup?.();
  };
  const attach = element => {
    if (!pending || !isCurrent() || release) return;
    const cleanup = mount(element);
    if (!cleanup) return;
    if (!pending || !isCurrent()) {
      cleanup();
      return;
    }
    release = cleanup;
    return () => {
      if (release === cleanup) disposeContent();
    };
  };

  try {
    handle = ctx.ui?.mount?.("floating", attach);
  } catch (cause) {
    disposeContent();
    ctx.log?.("warn", `打开账号浮层失败：${formatError(cause)}`);
  }
  const mounted = typeof handle?.dispose === "function";
  if (!mounted) {
    disposeContent();
    pending = false;
    if (fallback && isCurrent()) release = mount(null);
  }
  return {
    mounted,
    dispose() {
      pending = false;
      disposeContent();
      handle?.dispose?.();
      handle = undefined;
    },
  };
}
