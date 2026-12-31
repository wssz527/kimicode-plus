import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { WindowsAttachStatusPanel, type WindowsAttachReport } from "./WindowsAttachStatus";
import { errorText } from "./workbench/pieces";
import { Toggle } from "./ui";
import {
  FallbackNotice,
  PluginsSettingsSection,
} from "./OfficialSettingsSections";
import { resolveSettingsFallbacks } from "../plugin-runtime/contracts";
import { api, describeHostUIStatus, type Health, type HostUIStatus, type Settings } from "../api";
import { features } from "../features";
import { syncPluginHost } from "../plugin-runtime/host";
import { readAddonFeatures, writeAddonFeatures, type AddonFeatures, resetAccountVault, type AccountsState, type NativeHost } from "../native";
import "../styles/native-settings-surface.css";

export interface ContractProbe {
  id: string;
  group: "dom" | "api" | string;
  label: string;
  status: "available" | "disabled" | "untested" | string;
  reason?: string;
  detail?: string;
  checkedAt?: string;
}

export interface ContractReport {
  appVersion?: string;
  electron?: string;
  verified: boolean;
  versionNote?: string;
  updatedAt?: string;
  probes: ContractProbe[];
}

const FEATURE_ENTRIES: ReadonlyArray<{
  label: string;
  where: string;
  tab: string;
  note: string;
  focusPluginId?: string;
}> = [
  { label: "增强插件", where: "插件 → KimiCode+", tab: "plugins-ekd", note: "安装、启用或更新增强插件。" },
  {
    label: "浏览器扩展桥接",
    where: "插件 → KimiCode+",
    tab: "plugins-ekd",
    focusPluginId: "kimicode-plus.browser-ext",
    note: "在 Chrome 或 Edge 的 Kimi 扩展中使用已配置的模型。",
  },
];

function MultiSessionSetting({ host }: { host: NativeHost }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let pending = true;
    const unsubscribe = host.subscribe<Partial<AddonFeatures>>("features", next => {
      if (typeof next?.multiSession !== "boolean") return;
      pending = false;
      setEnabled(next.multiSession);
      setError("");
    });
    void readAddonFeatures(host).then(next => {
      if (pending) setEnabled(next.multiSession);
    }).catch(cause => {
      if (pending) setError(errorText(cause));
    });
    return () => { pending = false; unsubscribe(); };
  }, [host, retry]);

  async function toggle(next: boolean) {
    if (busy || enabled === null) return;
    setBusy(true);
    setError("");
    try {
      const current = await readAddonFeatures(host);
      const saved = await writeAddonFeatures(host, { ...current, multiSession: next });
      setEnabled(saved.multiSession);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ekds-row">
      <span className="ekds-row-label">
        <strong>会话并排</strong>
        <small>从顶栏「会话信息」或任务总览打开，最多同时查看 3 个会话。</small>
        {error ? <small role="alert">{error}</small> : null}
      </span>
      {error && enabled === null ? (
        <button type="button" className="ekds-btn" onClick={() => { setError(""); setRetry(n => n + 1); }}>重试</button>
      ) : (
        <Toggle label="会话并排" checked={enabled === true} disabled={busy || enabled === null} onChange={next => void toggle(next)} />
      )}
    </div>
  );
}

/**
 * The KimiCode+ settings tab is the minimal microkernel control surface:
 * core status, safe mode, core updates, auto-attach, quick link to the plugins
 * catalog, credential vault, and collapsible advanced diagnostics.
 */
export function SettingsWindow({
  host,
  openPlugins,
  standalonePlugins,
  initialContracts = null,
}: {
  host: NativeHost;
  openPlugins?: (pluginId?: string) => Promise<void>;
  standalonePlugins?: boolean;
  initialContracts?: ContractReport | null;
}) {
  const [contracts, setContracts] = useState<ContractReport | null>(initialContracts);
  const contractsPromise = useRef<Promise<ContractReport | null> | null>(null);

  const loadContracts = useCallback(async () => {
    // The diagnostics body and this summary both need the report on mount. One
    // shared in-flight request keeps them from hitting `contracts.status` twice.
    if (contractsPromise.current) return contractsPromise.current;
    const request = host.request<ContractReport>("contracts.status")
      .then((next) => {
        if (next && typeof next === "object") setContracts(next);
        return next ?? null;
      })
      .catch(() => null)
      .finally(() => { contractsPromise.current = null; });
    contractsPromise.current = request;
    return request;
  }, [host]);

  useEffect(() => {
    void loadContracts();
  }, [loadContracts]);

  // One report feeds both this summary and the diagnostics body; the panel's own
  // read and this initial read used to hit `contracts.status` twice on mount.
  const onContractsChange = useCallback((next: ContractReport | null) => setContracts(next), []);

  const [liveProbes, setLiveProbes] = useState<ContractProbe[] | null>(null);
  useEffect(() => {
    const onProbes = (event: Event) => setLiveProbes((event as CustomEvent<ContractProbe[]>).detail);
    window.addEventListener("ekd:settings-probes", onProbes);
    return () => window.removeEventListener("ekd:settings-probes", onProbes);
  }, []);

  const fallbacks = resolveSettingsFallbacks(liveProbes ?? contracts?.probes);
  const hasSlotFallback = Boolean(fallbacks.account || fallbacks.agent || fallbacks.lab || fallbacks.plugins);
  const onFallbackHost = useCallback((node: HTMLDivElement | null) => {
    if (node) window.dispatchEvent(new CustomEvent("ekd:settings-slot-fallback-ready"));
  }, []);

  const openFeatureEntry = useCallback((entry: { focusPluginId?: string }) => {
    const opening = openPlugins ? openPlugins(entry.focusPluginId) : host.openSettings("plugins-ekd").then(() => {
      if (entry.focusPluginId) window.dispatchEvent(new CustomEvent("ekd:focus-plugin", { detail: { id: entry.focusPluginId } }));
    });
    void opening.catch(() => {});
  }, [host, openPlugins]);

  return (
    <div className="ekds ekds-flat" data-ekd-settings-root="flat">
      <section className="ekds-sec" data-ekd-section="entries">
        <div className="ekds-sec-head">
          <h2 className="ekds-sec-title">功能入口</h2>
        </div>
        <div className="ekds-group" data-ekd-entry-summary="true">
          {FEATURE_ENTRIES.map(entry => (
            <button
              type="button"
              className="ekds-row ekds-row-button"
              key={entry.label}
              title={`打开${standalonePlugins ? "增强插件" : entry.where}`}
              onClick={() => openFeatureEntry(entry)}
            >
              <span className="ekds-row-label">
                <strong>{entry.label}</strong>
                <small>{entry.note}</small>
              </span>
              <span className="ekds-row-aside ekds-entry-link">
                {standalonePlugins ? "打开" : entry.where}
                <span aria-hidden="true">›</span>
              </span>
            </button>
          ))}
          <MultiSessionSetting host={host} />
        </div>
      </section>

      <section className="ekds-sec" data-ekd-section="diagnostics">
        <div className="ekds-sec-head">
          <h2 className="ekds-sec-title">状态与诊断</h2>
        </div>
        <DiagnosticsSection
          host={host}
          contracts={contracts}
          onContractsChange={onContractsChange}
          reloadContracts={loadContracts}
        />
      </section>

      <section className="ekds-sec" data-ekd-section="vault" data-ekd-vault-section="true">
        <div className="ekds-sec-head">
          <h2 className="ekds-sec-title">安全与凭据保险库</h2>
        </div>
        <CredentialVaultSection host={host} />
      </section>

      {fallbacks.account ? (
        <section className="ekds-sec" data-ekd-fallback="account">
          <div className="ekds-sec-head">
            <h2 className="ekds-sec-title">账户</h2>
          </div>
          <FallbackNotice
            label="账户"
            reason={fallbacks.account.reason || "官方「账户」设置页结构已变；如已安装多账号管理扩展，其界面会自动回落到下方插槽区。"}
          />
        </section>
      ) : null}

      {fallbacks.agent ? (
        <section className="ekds-sec" data-ekd-fallback="agent">
          <div className="ekds-sec-head">
            <h2 className="ekds-sec-title">智能体与会话</h2>
          </div>
          <FallbackNotice
            label="智能体与会话"
            reason={fallbacks.agent.reason || "官方「智能体与会话」设置页结构已变；如已安装子代理与权限扩展，其界面会自动回落到下方插槽区。"}
          />
        </section>
      ) : null}

      {fallbacks.plugins ? (
        <section className="ekds-sec" data-ekd-fallback="plugins">
          <PluginsSettingsSection
            host={host}
            fallbackReason={fallbacks.plugins.reason || "官方「插件」设置页结构已变"}
          />
        </section>
      ) : null}

      {hasSlotFallback ? (
        <div ref={onFallbackHost} className="ekds-sec ekds-slot-fallback-host" data-ekd-settings-slot-fallback="true" />
      ) : null}
    </div>
  );
}

type AttachStatus = WindowsAttachReport & {
  platform?: string;
  autoAttachKind?: string;
  host: {
    running?: boolean;
    reason?: string;
    pid?: number;
    isolated?: boolean;
    dailyInstance?: boolean;
    debugInstance?: boolean;
    fuse?: string;
    inspectorBusy?: boolean;
    consentRequired?: boolean;
    appVersion?: string;
    electron?: string;
    debugPort?: number;
    debugPortWarning?: string;
  };
  agent: { enabled: boolean; path?: string; error?: string; needsMigration?: boolean; corePath?: string; launcherPath?: string; legacyCorePresent?: boolean };
  last?: {
    status?: string;
    error?: string;
    consentRequired?: boolean;
    hostPid?: number;
    appVersion?: string;
    electron?: string;
    verified?: boolean;
    versionNote?: string;
    daily?: boolean;
    platform?: string;
    debugPort?: number;
    debugPortWarning?: string;
  };
  available: boolean;
  unavailableReason?: string;
};

const CONTRACT_STATUS_TEXT: Record<string, string> = {
  available: "可用",
  disabled: "已停用",
  untested: "未检测",
};

const CONTRACT_STATUS_CLASS: Record<string, string> = {
  available: "ready",
  disabled: "faulted",
  untested: "unknown",
};

type DiagnosticsFile = {
  path: string;
  available: boolean;
  bytes?: number;
  tail?: string;
  head?: string;
  truncated?: boolean;
  note?: string;
};

type Diagnostics = { attachLog: DiagnosticsFile; notices: DiagnosticsFile };

export interface CoreUpdateStatus {
  state: "idle" | "checking" | "up_to_date" | "available" | "downloading" | "verifying" | "restarting" | "updated" | "rolled_back" | "error";
  currentVersion: string;
  latestVersion?: string;
  checkedAt?: string;
  publishedAt?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  updateAvailable: boolean;
  canApply: boolean;
  cannotApplyReason?: string;
  autoCheck?: boolean;
  note?: string;
  error?: string;
  downloadedBytes: number;
  totalBytes: number;
  lastAttempt?: {
    state: "restarting" | "updated" | "rolled_back" | "error";
    targetVersion: string;
    previousVersion: string;
    completedAt?: string;
    error?: string;
  };
}

const FUSE_TEXT: Record<string, string> = {
  ready: "允许临时调试端点",
  "signal-disabled": "已禁用调试信号，无法接入",
  "unknown-layout": "无法识别该版本的调试开关",
};

function byteText(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function coreUpdateBusy(state?: CoreUpdateStatus["state"]): boolean {
  return state === "checking" || state === "downloading" || state === "verifying" || state === "restarting";
}

export type CoreUpdatePollState = {
  status: CoreUpdateStatus | null;
  reconnecting: boolean;
  disconnected: boolean;
};

export function reduceCoreUpdatePoll(
  prev: CoreUpdatePollState,
  next: CoreUpdateStatus | null,
  reconnecting: boolean,
): CoreUpdatePollState {
  return {
    status: next ?? prev.status,
    reconnecting,
    disconnected: next === null && reconnecting,
  };
}

export function coreUpdateText(status: CoreUpdateStatus | null, reconnecting = false, disconnected = false): string {
  if (disconnected) return "核心连接暂时中断，正在确认状态…";
  if (status?.state === "restarting") return "正在重启并检查核心状态，请稍候…";
  if (reconnecting) return "核心连接暂时中断，正在确认状态…";
  switch (status?.state) {
    case "checking": return "正在检查更新…";
    case "downloading": {
      if (status.totalBytes > 0) {
        const percent = Math.min(100, Math.floor(100 * status.downloadedBytes / status.totalBytes));
        return `正在下载安装包 · ${percent}%`;
      }
      return status.downloadedBytes > 0 ? `正在下载安装包 · ${byteText(status.downloadedBytes)}` : "正在下载安装包…";
    }
    case "verifying": return "正在校验并准备安装…";
    case "available": return status.canApply ? "有新版本可更新" : "有新版本可手动下载";
    case "up_to_date": return status.note || "当前已是最新版本";
    case "updated": return `核心已更新至 ${status.currentVersion}`;
    case "rolled_back": return status.error || "更新失败，已回滚";
    case "error": return status.error || "更新操作失败，请重试";
    case "idle": return "尚未检查更新";
    default: return "正在读取版本状态…";
  }
}

export function checkCoreUpdate(host: Pick<NativeHost, "request">): Promise<CoreUpdateStatus> {
  return host.request<CoreUpdateStatus>("update.check");
}

export function setCoreAutoCheck(
  host: Pick<NativeHost, "request">,
  enabled: boolean,
): Promise<CoreUpdateStatus> {
  return host.request<CoreUpdateStatus>("update.autoCheck", { enabled });
}

export async function watchCoreUpdate(
  host: Pick<NativeHost, "request">,
  observe: (status: CoreUpdateStatus | null, reconnecting: boolean) => void,
  signal: AbortSignal,
  pause: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 750)),
  now: () => number = Date.now,
): Promise<CoreUpdateStatus | null> {
  let restartDeadline: number | undefined;
  while (!signal.aborted) {
    const status = await host.request<CoreUpdateStatus>("update.status").catch(() => null);
    if (signal.aborted) break;
    const reconnecting = !status || status.state === "restarting";
    observe(status, reconnecting);
    if (status && !coreUpdateBusy(status.state)) return status;
    if (reconnecting) {
      restartDeadline ??= now() + 2 * 60_000;
      if (now() >= restartDeadline) break;
    } else {
      restartDeadline = undefined;
    }
    await pause();
  }
  return null;
}

function dateText(value: string | undefined, dateOnly = false): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return dateOnly ? date.toLocaleDateString("zh-CN") : date.toLocaleString("zh-CN");
}

function CoreUpdateSection({ host, fallbackVersion, onVersion, onRecovered }: {
  host: NativeHost;
  fallbackVersion?: string;
  onVersion: (version: string) => void;
  onRecovered: () => void;
}) {
  const [pollState, setPollState] = useState<CoreUpdatePollState>({
    status: null,
    reconnecting: false,
    disconnected: false,
  });
  const [pending, setPending] = useState<"check" | "apply" | "auto" | null>(null);
  const [tracking, setTracking] = useState(false);
  const [error, setError] = useState("");
  const { status, reconnecting, disconnected } = pollState;

  const receive = useCallback((next: CoreUpdateStatus) => {
    setPollState(prev => ({ status: next, reconnecting: prev.reconnecting && next.state === "restarting", disconnected: false }));
    onVersion(next.currentVersion);
  }, [onVersion]);

  useEffect(() => {
    let active = true;
    void host.request<CoreUpdateStatus>("update.status").then(next => {
      if (!active) return;
      receive(next);
      if (coreUpdateBusy(next.state)) setTracking(true);
    }).catch(cause => {
      if (active) setError(errorText(cause));
    });
    return () => { active = false; };
  }, [host, receive]);

  // Background auto-checks and top-bar update actions publish the same status, so
  // the card stays in sync without polling while the user is reading it.
  useEffect(() => host.subscribe<CoreUpdateStatus>("update", next => {
    if (next && typeof next === "object" && "state" in next) {
      receive(next);
      // A download started from the top-bar pill must make this card poll too,
      // otherwise it would sit on "正在下载" until the user reopens the page.
      if (coreUpdateBusy(next.state)) setTracking(true);
    }
  }), [host, receive]);

  useEffect(() => {
    if (!tracking) return;
    const monitor = new AbortController();
    let restartObserved = false;
    void watchCoreUpdate(host, (next, pollReconnecting) => {
      restartObserved ||= pollReconnecting;
      setPollState(prev => reduceCoreUpdatePoll(prev, next, pollReconnecting));
      if (next) onVersion(next.currentVersion);
    }, monitor.signal).then(next => {
      if (monitor.signal.aborted) return;
      setPollState(prev => ({ status: next ?? prev.status, reconnecting: false, disconnected: false }));
      setTracking(false);
      if (!next || (restartObserved && next.state === "idle")) {
        setError("暂时无法确认更新结果，请确认核心是否运行后再检查更新。");
      }
      if (next && (restartObserved || next.state === "updated" || next.state === "rolled_back")) onRecovered();
    });
    return () => monitor.abort();
  }, [host, onRecovered, onVersion, tracking]);

  async function check() {
    setPending("check");
    setError("");
    try {
      receive(await checkCoreUpdate(host));
    } catch (cause) {
      setError(errorText(cause));
      const next = await host.request<CoreUpdateStatus>("update.status").catch(() => null);
      if (next) receive(next);
    } finally {
      setPending(null);
    }
  }

  async function apply() {
    if (!status?.canApply) return;
    setPending("apply");
    setError("");
    try {
      const next = await host.request<CoreUpdateStatus>("update.apply");
      receive(next);
      setTracking(true);
    } catch (cause) {
      const next = await host.request<CoreUpdateStatus>("update.status").catch(() => null);
      if (next) {
        receive(next);
        if (coreUpdateBusy(next.state) || next.state === "updated" || next.state === "rolled_back") {
          setTracking(true);
        } else if (next.state !== "error") {
          setError(errorText(cause));
        }
      } else {
        setPollState(prev => reduceCoreUpdatePoll(prev, null, true));
        setTracking(true);
      }
    } finally {
      setPending(null);
    }
  }

  async function toggleAutoCheck(enabled: boolean) {
    if (pending !== null) return;
    setPending("auto");
    setError("");
    try {
      receive(await setCoreAutoCheck(host, enabled));
    } catch (cause) {
      setError(errorText(cause));
      const next = await host.request<CoreUpdateStatus>("update.status").catch(() => null);
      if (next) receive(next);
    } finally {
      setPending(null);
    }
  }

  const busy = pending !== null || tracking;
  const autoCheck = status?.autoCheck !== false;
  const checked = dateText(status?.checkedAt);
  const published = dateText(status?.publishedAt, true);
  const message = pending === "check" ? "正在检查更新…" : pending === "apply" ? "正在准备下载…" : coreUpdateText(status, reconnecting, disconnected);
  const stateClass = error || status?.state === "error" || status?.state === "rolled_back" ? "faulted" : status?.state === "up_to_date" || status?.state === "updated" ? "ready" : "unknown";
  const previousError = status?.lastAttempt?.error;
  return <div className="ekds-group ekds-update" aria-label="版本更新">
    <div className="ekds-row">
      <span className="ekds-row-label">
        <strong>版本更新</strong>
        <small>当前版本 {status?.currentVersion || fallbackVersion || "未知"}{checked ? ` · 检查于 ${checked}` : ""}</small>
      </span>
      <button type="button" className="ekds-btn" onClick={() => void check()} disabled={busy}>检查更新</button>
    </div>
    <div className="ekds-update-status" role="status" aria-live="polite">
      <p className={`ekds-note ekds-state is-${stateClass}`}>{error || message}</p>
      {previousError && previousError !== message ? <p className="ekds-note">{previousError}</p> : null}
      {status?.state === "downloading" && status.totalBytes > 0 && !reconnecting ? (
        <progress value={Math.min(status.downloadedBytes, status.totalBytes)} max={status.totalBytes} aria-label="更新下载进度" />
      ) : null}
    </div>
    <div className="ekds-row">
      <span className="ekds-row-label">
        <strong>自动检查更新</strong>
        <small>后台定期检测 KimiCode+ 新版本；发现新版本时在主界面顶栏显示更新提示，不会自动重启客户端。</small>
      </span>
      <Toggle
        label="自动检查更新"
        checked={autoCheck}
        disabled={pending !== null}
        onChange={value => void toggleAutoCheck(value)}
      />
    </div>
    {status?.updateAvailable ? <>
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>新版本 {status.latestVersion}</strong>
          {published ? <small>发布于 {published}</small> : null}
          {status.releaseUrl ? <a className="ekds-update-link" href={status.releaseUrl} target="_blank" rel="noreferrer">查看发布页</a> : null}
        </span>
        {status.canApply ? (
          <button type="button" className="ekds-btn is-primary" onClick={() => void apply()} disabled={busy}>下载并更新</button>
        ) : null}
      </div>
      <p className="ekds-note ekds-update-note">
        {status.canApply ? "更新并重启核心后，已安装的增强插件会自动保持兼容，原有配置与数据不变。" : status.cannotApplyReason}
      </p>
      {status.releaseNotes ? <details className="ekds-update-notes">
        <summary>更新说明</summary>
        <pre className="ekds-log" tabIndex={0} aria-label="更新说明">{status.releaseNotes}</pre>
      </details> : null}
    </> : status?.releaseUrl && (error || status.state === "error" || status.state === "rolled_back" || (status.state === "up_to_date" && status.latestVersion)) ? (
      <p className="ekds-note ekds-update-note"><a className="ekds-update-link" href={status.releaseUrl} target="_blank" rel="noreferrer">查看发布页</a></p>
    ) : null}
  </div>;
}

export function HostUISection({
  host,
  initialStatus = null,
}: {
  host: NativeHost;
  initialStatus?: HostUIStatus | null;
}) {
  const [status, setStatus] = useState<HostUIStatus | null>(initialStatus);
  const [busy, setBusy] = useState<"check" | "apply" | "reset" | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let active = true;
    void host.request<HostUIStatus>("hostui.status")
      .then(next => {
        if (active && next && typeof next === "object") setStatus(next);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [host]);

  if (!status) return null;

  const summary = describeHostUIStatus(status);

  async function runAction(kind: "check" | "apply" | "reset") {
    if (busy) return;
    setBusy(kind);
    setError("");
    setNote("");
    try {
      const next = await host.request<HostUIStatus>(`hostui.${kind}`);
      if (next && typeof next === "object") setStatus(next);
      if (kind === "check") {
        setNote(next?.updateAvailable ? `发现宿主 UI 资源包 v${next.latestVersion}` : "当前宿主 UI 资源包已是最新");
      } else if (kind === "apply") {
        setNote("已应用最新签名宿主 UI 资源包，重新接入或刷新窗口后生效。");
      } else {
        setNote("已重置回核心内嵌宿主 UI 资源包。");
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ekds-group" data-ekd-hostui-section="true">
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>界面热更新包</strong>
          <small>
            {summary.label}
            {status.checkedAt ? ` · 检查于 ${dateText(status.checkedAt)}` : ""}
          </small>
        </span>
        <div className="ekds-row-actions">
          <button type="button" className="ekds-btn" onClick={() => void runAction("check")} disabled={busy !== null}>
            {busy === "check" ? "检查中…" : "检查界面包"}
          </button>
          {status.updateAvailable && status.coreCompatible ? (
            <button type="button" className="ekds-btn is-primary" onClick={() => void runAction("apply")} disabled={busy !== null}>
              {busy === "apply" ? "应用中…" : `热更 v${status.latestVersion}`}
            </button>
          ) : null}
          {summary.showResetButton ? (
            <button type="button" className="ekds-btn" onClick={() => void runAction("reset")} disabled={busy !== null}>
              {busy === "reset" ? "重置中…" : summary.resetButtonLabel}
            </button>
          ) : null}
        </div>
      </div>
      {status.fallbackReason ? (
        <p className="ekds-note ekds-update-note">已回退内嵌版：{status.fallbackReason}</p>
      ) : null}
      {status.updateAvailable && !status.coreCompatible && status.minCoreVersion ? (
        <p className="ekds-note ekds-update-note">最新界面包 v{status.latestVersion} 需要核心版本 {status.minCoreVersion} 及以上。</p>
      ) : null}
      {error ? <p className="ekds-note is-error ekds-update-note">{error}</p> : null}
      {note ? <p className="ekds-note ekds-update-note">{note}</p> : null}
    </div>
  );
}

export interface CredentialVaultStatus {
  unlocked: boolean;
  osKeychain: boolean;
  osKeychainAvailable: boolean;
  osKeychainRetryable?: boolean;
  osKeychainBackend: string;
  legacyPasswordVault: boolean;
}

export type CredentialVaultMode = "os-unlocked" | "pending-migration" | "manual-unlocked" | "locked" | "unavailable";

export function describeCredentialVault(status: CredentialVaultStatus | null): {
  mode: CredentialVaultMode;
  badge: string;
  tone: "ready" | "warn" | "unknown";
  backendLabel: string;
  showPasswordForm: boolean;
  showMigrateButton: boolean;
  showResetEntry: boolean;
} {
  if (!status) {
    return {
      mode: "locked",
      badge: "未知",
      tone: "unknown",
      backendLabel: "",
      showPasswordForm: false,
      showMigrateButton: false,
      showResetEntry: false,
    };
  }
  const backendLabel =
    status.osKeychainBackend === "MACOS_KEYCHAIN"
      ? "macOS 钥匙串"
      : status.osKeychainBackend === "WINDOWS_DPAPI"
        ? "Windows DPAPI"
        : "";
  if (!status.unlocked && status.osKeychainRetryable) {
    return {
      mode: "unavailable", badge: "暂不可用", tone: "unknown", backendLabel,
      showPasswordForm: false, showMigrateButton: false, showResetEntry: false,
    };
  }
  if (status.unlocked && status.osKeychain) {
    return {
      mode: "os-unlocked",
      badge: "已解锁",
      tone: "ready",
      backendLabel,
      showPasswordForm: false,
      showMigrateButton: false,
      showResetEntry: false,
    };
  }
  if (status.unlocked && status.osKeychainAvailable) {
    return {
      mode: "pending-migration",
      badge: "待迁移",
      tone: "warn",
      backendLabel,
      showPasswordForm: true,
      showMigrateButton: true,
      showResetEntry: false,
    };
  }
  if (status.unlocked) {
    return {
      mode: "manual-unlocked",
      badge: "已解锁",
      tone: "ready",
      backendLabel,
      showPasswordForm: false,
      showMigrateButton: false,
      showResetEntry: false,
    };
  }
  return {
    mode: "locked",
    badge: "已锁定",
    tone: "warn",
    backendLabel,
    showPasswordForm: true,
    showMigrateButton: false,
    showResetEntry: status.legacyPasswordVault,
  };
}

function normalizeVaultResponse(raw: {
  unlocked?: boolean;
  osKeychain?: boolean;
  osKeychainAvailable?: boolean;
  osKeychainRetryable?: boolean;
  osKeychainBackend?: string;
  legacyPasswordVault?: boolean;
}): CredentialVaultStatus {
  return {
    unlocked: raw.unlocked === true,
    osKeychain: raw.osKeychain === true,
    osKeychainAvailable: raw.osKeychainAvailable === true,
    osKeychainRetryable: raw.osKeychainRetryable === true,
    osKeychainBackend: typeof raw.osKeychainBackend === "string" ? raw.osKeychainBackend : "",
    legacyPasswordVault: raw.legacyPasswordVault === true,
  };
}

function normalizeAccountsVaultState(raw: AccountsState): CredentialVaultStatus {
  return {
    unlocked: raw.vaultUnlocked === true,
    osKeychain: raw.vaultOsKeychain === true,
    osKeychainAvailable: raw.vaultOsKeychainAvailable === true,
    osKeychainBackend: typeof raw.vaultOsKeychainBackend === "string" ? raw.vaultOsKeychainBackend : "",
    legacyPasswordVault: raw.legacyPasswordVault === true,
  };
}

export function CredentialVaultSection({
  host,
  initialStatus = null,
}: {
  host: NativeHost;
  initialStatus?: CredentialVaultStatus | null;
}) {
  const [status, setStatus] = useState<CredentialVaultStatus | null>(initialStatus);
  const [loading, setLoading] = useState(initialStatus === null);
  const [password, setPassword] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState<"unlock" | "migrate" | "reset" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadID = useRef(0);
  const loadVault = useCallback(async (manual = false) => {
    if (manual) setLoading(true);
    const key = ++loadID.current;
    try {
      const next = await (manual ? features.retryVault() : features.vault());
      if (key !== loadID.current) return;
      setStatus(normalizeVaultResponse(next));
      if (next.unlocked || next.osKeychainRetryable) {
        setPassword("");
        setConfirmReset(false);
      }
      setError("");
    } catch (cause) {
      if (key === loadID.current) setError(errorText(cause));
    } finally {
      if (key === loadID.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialStatus === null) {
      void loadVault();
    }
    const unsub = host.subscribe("accounts", () => {
      void loadVault();
    });
    return () => {
      ++loadID.current;
      unsub();
    };
  }, [host, initialStatus, loadVault]);

  useEffect(() => {
    if (!status?.osKeychainRetryable) return;
    const retry = setTimeout(() => void loadVault(), 2500);
    return () => clearTimeout(retry);
  }, [status?.osKeychainRetryable, loadVault]);

  const view = describeCredentialVault(status);

  async function handleUnlock(intent: "unlock" | "migrate") {
    if (!password.trim() || busy !== null) return;
    const wasUnlocked = status?.unlocked === true;
    setBusy(intent);
    setError("");
    setNotice("");
    try {
      await features.unlock(password);
      setPassword("");
      const next = normalizeVaultResponse(await features.vault());
      ++loadID.current;
      setStatus(next);
      setConfirmReset(false);
      if (next.osKeychain) {
        setNotice(
          wasUnlocked
            ? "已迁移至系统钥匙串，之后启动将自动解锁。"
            : "凭据保险库已解锁并迁移至系统钥匙串，之后启动将自动解锁。",
        );
      } else if (intent === "migrate") {
        setNotice("凭据保险库已解锁，但系统钥匙串写入未生效，请检查系统钥匙串授权。");
      } else {
        setNotice("加密凭据保险库已解锁。");
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  }

  async function handleReset() {
    if (busy !== null) return;
    setBusy("reset");
    setError("");
    setNotice("");
    try {
      const next = await resetAccountVault(host);
      const normalized = normalizeAccountsVaultState(next);
      ++loadID.current;
      setStatus(normalized);
      setConfirmReset(false);
      setPassword("");
      setNotice(
        normalized.unlocked
          ? "已重置并切换为系统钥匙串自动托管，当前官方登录状态未受影响。"
          : "凭据保险库已重置，请设置新的加密库密码；当前官方登录状态未受影响。",
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(null);
    }
  }

  if (loading && !status) {
    return (
      <div className="ekds-group">
        <div className="ekds-row">
          <span className="ekds-row-label">
            <strong>凭据保险库</strong>
            <small>正在加载…</small>
          </span>
        </div>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="ekds-group">
        <div className="ekds-row">
          <span className="ekds-row-label">
            <strong>凭据保险库</strong>
            <small>{error || "暂时无法读取凭据保险库状态。"}</small>
          </span>
          <button type="button" className="ekds-btn" onClick={() => void loadVault()}>
            重试
          </button>
        </div>
      </div>
    );
  }

  if (view.mode === "unavailable") {
    return <div className="ekds-row" data-ekd-vault-status="unavailable">
      <span className="ekds-row-label">
        <strong>暂时无法访问系统钥匙串</strong>
        <small>已保存的账号和密钥暂不可用，其他功能可以继续使用。</small>
      </span>
      <button type="button" className="ekds-btn" disabled={loading} onClick={() => void loadVault(true)}>{loading ? "正在重试…" : "重试"}</button>
    </div>;
  }

  if (view.mode === "os-unlocked") {
    return (
      <div className="ekds-group">
        <div className="ekds-row">
          <span className="ekds-row-label">
            <strong>凭据保险库</strong>
            <small>
              {view.backendLabel || "系统钥匙串"}自动保管，无需额外密码
            </small>
          </span>
          <span className="ekds-state is-ready" data-ekd-vault-status="os-unlocked">
            {view.badge}
          </span>
        </div>
        {notice ? <p className="ekds-note is-ok ekds-update-note" role="status">{notice}</p> : null}
      </div>
    );
  }

  if (view.mode === "manual-unlocked") {
    return (
      <div className="ekds-group">
        <div className="ekds-row">
          <span className="ekds-row-label">
            <strong>凭据保险库</strong>
            <small>已手动解锁。当前系统未检测到可用的钥匙串服务，重启核心后需要重新输入密码。</small>
          </span>
          <span className="ekds-state is-ready" data-ekd-vault-status="manual-unlocked">
            {view.badge}
          </span>
        </div>
        {notice ? <p className="ekds-note is-ok ekds-update-note" role="status">{notice}</p> : null}
      </div>
    );
  }

  const isPendingMigration = view.mode === "pending-migration";
  const legacyVault = !status.unlocked && status.legacyPasswordVault;
  const migratingVault = Boolean(status.osKeychainAvailable);

  return (
    <div className="ekds-body">
      <form
        className="ekds-group ekds-acc-unlock"
        onSubmit={event => {
          event.preventDefault();
          void handleUnlock(isPendingMigration ? "migrate" : "unlock");
        }}
      >
        <div className="ekds-row">
          <span className="ekds-row-label">
            <strong>
              {isPendingMigration
                ? "凭据保险库待迁移至系统钥匙串"
                : legacyVault
                  ? "解锁已保存的账号和密钥"
                  : "设置本地凭据密码"}
            </strong>
            <small>
              {isPendingMigration
                ? `当前保险库已手动解锁，尚未交由${view.backendLabel || "系统钥匙串"}托管。输入原密码即可一键迁移，后续启动将自动解锁。`
                : migratingVault
                  ? `解锁后将尝试由${view.backendLabel || "系统钥匙串"}自动保管。`
                  : legacyVault ? "输入原密码即可使用，重启后需重新输入。" : "需要保存账号或密钥时再设置，密码至少 12 字节。"}
            </small>
          </span>
          <span className={`ekds-state is-${view.tone}`} data-ekd-vault-status={view.mode}>
            {view.badge}
          </span>
        </div>
        <div className="ekds-row">
          <div className="ekds-acc-unlock-controls">
            <input
              type="password"
              className="ekds-input"
              placeholder={legacyVault || isPendingMigration ? "输入原密码" : "输入加密库密码"}
              aria-label="凭据保险库密码"
              autoComplete="current-password"
              data-ekd-vault-password="true"
              value={password}
              disabled={busy !== null}
              onChange={event => setPassword(event.target.value)}
            />
            {!isPendingMigration ? (
              <button
                type="submit"
                className="ekds-btn is-primary"
                data-ekd-vault-unlock="true"
                disabled={!password.trim() || busy !== null}
              >
                {busy === "unlock" ? "处理中…" : migratingVault ? "解锁并自动保管" : legacyVault ? "解锁" : "设置密码"}
              </button>
            ) : null}
            {view.showMigrateButton ? (
              <button
                type="submit"
                className="ekds-btn is-primary"
                data-ekd-vault-migrate="true"
                disabled={!password.trim() || busy !== null}
              >
                {busy === "migrate" ? "迁移中…" : "一键迁移至系统钥匙串"}
              </button>
            ) : null}
          </div>
        </div>
        {view.showResetEntry && !confirmReset ? (
          <details className="ekds-note">
            <summary>忘记密码</summary>
            <button
              type="button"
              className="ekds-btn"
              disabled={busy !== null}
              data-ekd-vault-reset="open"
              onClick={() => {
                setConfirmReset(true);
                setError("");
                setNotice("");
              }}
            >
              忘记密码，重置凭据库
            </button>
          </details>
        ) : null}
      </form>

      {view.showResetEntry && confirmReset ? (
        <div
          className="ekds-acc-confirm"
          role="group"
          aria-label="重置凭据保险库确认"
          data-ekd-vault-reset="confirm"
        >
          <strong>确认重置凭据保险库？</strong>
          <p className="ekds-note">
            重置会删除所有已保存的账号、令牌和插件密钥，
            {migratingVault
              ? "并立即建立一个由系统钥匙串托管的新库。"
              : "随后需要设置一个新的加密库密码。"}
            这不会让你退出当前官方 Kimi 账号，登录状态保持不变。
          </p>
          <div className="ekds-acc-confirm-actions">
            <button
              type="button"
              className="ekds-btn is-danger"
              data-ekd-vault-reset-confirm="true"
              disabled={busy !== null}
              onClick={() => void handleReset()}
            >
              {busy === "reset" ? "重置中…" : "确认重置凭据库"}
            </button>
            <button
              type="button"
              className="ekds-btn"
              disabled={busy !== null}
              onClick={() => setConfirmReset(false)}
            >
              取消
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className="ekds-note is-error" role="alert">{error}</p> : null}
      {notice ? <p className="ekds-note is-ok" role="status">{notice}</p> : null}
    </div>
  );
}

function SafeModeSection({ onChanged }: { onChanged?: () => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let active = true;
    void api.settings.get()
      .then(next => {
        if (active && next && typeof next === "object") setSettings(next);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  async function toggleSafeMode(nextSafeMode: boolean) {
    if (busy || !settings) return;
    setBusy(true);
    setError("");
    setNote("");
    try {
      const updated = await api.settings.put({ ...settings, safeMode: nextSafeMode });
      setSettings(updated);
      const syncErr = await syncPluginHost();
      onChanged?.();
      setNote(
        syncErr
          ? `安全模式已${nextSafeMode ? "开启" : "关闭"}，但界面同步失败：${syncErr}`
          : nextSafeMode
            ? "安全模式已开启，全部增强插件已停用。"
            : "安全模式已关闭，可重新启用增强插件。",
      );
    } catch (cause) {
      setError(errorText(cause));
      const latest = await api.settings.get().catch(() => null);
      if (latest) setSettings(latest);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ekds-group" data-ekd-safe-mode-section="true">
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>安全模式</strong>
          <small>开启后停用全部增强插件并拒绝安装与启用，仅保留核心状态、诊断与更新，不会删除插件数据。</small>
        </span>
        <Toggle
          label="安全模式"
          checked={Boolean(settings?.safeMode)}
          disabled={busy || !settings}
          onChange={value => void toggleSafeMode(value)}
        />
      </div>
      {error ? <p className="ekds-note is-error ekds-update-note">{error}</p> : null}
      {note ? <p className="ekds-note ekds-update-note">{note}</p> : null}
    </div>
  );
}

/**
 * Connection state, host compatibility, the attach agent and the two real files
 * that explain a failed attach. The file excerpts come from the core with
 * secrets already stripped; the surface never claims a log it did not read.
 */
function DiagnosticsSection({
  host,
  contracts,
  onContractsChange,
  reloadContracts,
}: {
  host: NativeHost;
  contracts: ContractReport | null;
  onContractsChange: (next: ContractReport | null) => void;
  reloadContracts: () => Promise<ContractReport | null>;
}) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthTick, setHealthTick] = useState(0);
  const [coreVersion, setCoreVersion] = useState("");
  const [status, setStatus] = useState<AttachStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<Diagnostics | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [openLog, setOpenLog] = useState(false);
  const [openNotices, setOpenNotices] = useState(false);

  const [healthUnavailable, setHealthUnavailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const probe = async (attempt: number) => {
      try {
        const value = await api.health();
        if (cancelled) return;
        if (value.status !== "OK") throw new Error();
        setHealth(value);
        setHealthUnavailable(false);
      } catch {
        if (cancelled) return;
        if (attempt < 2) timer = setTimeout(() => void probe(attempt + 1), 500 * (attempt + 1));
        else setHealthUnavailable(true);
      }
    };
    void probe(0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [healthTick]);

  const refreshHealth = useCallback(() => {
    setHealthUnavailable(false);
    setHealthTick(tick => tick + 1);
  }, []);
  const reload = useCallback(async () => {
    try {
      const [next, files, contractReport] = await Promise.all([
        host.request<AttachStatus>("attach.status"),
        host.request<Diagnostics>("diagnostics.get"),
        // Shares the summary's single in-flight read instead of issuing a third.
        reloadContracts().catch(() => null),
      ]);
      setStatus(next);
      setDiagnostics(files);
      if (contractReport) onContractsChange(contractReport);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  }, [host, onContractsChange, reloadContracts]);

  const refreshAttach = useCallback(() => { void reload(); }, [reload]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const onAttachChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === "diagnostics") return;
      void reload();
    };
    window.addEventListener("ekd:attach-changed", onAttachChanged);
    return () => window.removeEventListener("ekd:attach-changed", onAttachChanged);
  }, [reload]);

  async function toggle(next: boolean) {
    setBusy(true);
    setError("");
    try {
      await host.request(next ? "attach.enable" : "attach.disable", next ? { allowDailyInstance: consent } : {});
      await reload();
      window.dispatchEvent(new CustomEvent("ekd:attach-changed", { detail: { source: "diagnostics" } }));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  const onRecovered = useCallback(() => {
    refreshHealth();
    void reload();
  }, [refreshHealth, reload]);
  const coreRunning = !healthUnavailable && (Boolean(coreVersion) || health?.status === "OK");
  const coreDiagnostics = <>
    <div className="ekds-group">
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>增强核心</strong>
          <small>{coreRunning ? `运行中 · 版本 ${coreVersion || health?.version || "未知"}` : healthUnavailable ? "暂时无法读取状态，稍后可重试" : "正在连接…"}</small>
        </span>
        <span className={`ekds-state is-${coreRunning ? "ready" : "unknown"}`}>{coreRunning ? "运行中" : healthUnavailable ? "状态未知" : "连接中"}</span>
        {healthUnavailable ? <button type="button" className="ekds-btn" onClick={refreshHealth}>重试</button> : null}
      </div>
    </div>
    <SafeModeSection onChanged={refreshHealth} />
    <CoreUpdateSection host={host} fallbackVersion={health?.version} onVersion={setCoreVersion} onRecovered={onRecovered} />
  </>;
  if (!status) {
    return <div className="ekds-body">
      {coreDiagnostics}
      <p className="ekds-note">{error || "正在读取宿主接入状态…"}</p>
      <details className="ekds-disclosure" data-ekd-advanced-diagnostics="true">
        <summary className="ekds-disclosure-summary">
          <span className="ekds-row-label">
            <strong>高级与排查</strong>
            <small>界面热更新包、契约检测、模块、接入日志与开源许可</small>
          </span>
          <Icon name="chevronDown" size={15} className="ekds-disclosure-chevron" />
        </summary>
        <div className="ekds-disclosure-body">
          <HostUISection host={host} />
        </div>
      </details>
    </div>;
  }
  const running = status.host.running === true;
  const daily = status.host.dailyInstance === true;
  const modules = (health?.modules ?? []).filter(module => module.id !== "bridge");
  const log = diagnostics?.attachLog;
  const notices = diagnostics?.notices;
  const detectedVersion = contracts?.appVersion || status.host.appVersion || status.last?.appVersion || "未知";
  const versionNote = contracts?.versionNote || status.last?.versionNote || "";
  const isWindowsLauncher = status.autoAttachKind === "windows_launcher" || status.platform === "windows";
  const debugPortWarning = status.host.debugPortWarning || status.last?.debugPortWarning || "";
  const domProbes = (contracts?.probes ?? []).filter(probe => probe.group === "dom");
  const apiProbes = (contracts?.probes ?? []).filter(probe => probe.group === "api");
  return <div className="ekds-body">
    {coreDiagnostics}
    <div className="ekds-group">
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>Kimi Code</strong>
          <small>{running ? `${daily ? "日常客户端" : "隔离宿主"} · 版本 ${detectedVersion}` : status.host.reason || "未检测到正在运行的客户端"}</small>
        </span>
        <span className={`ekds-state is-${running ? "ready" : "unknown"}`}>{running ? "运行中" : "未运行"}</span>
      </div>
      {debugPortWarning ? <div className="ekds-row" data-ekd-debug-port-warning="true">
        <span className="ekds-row-label">
          <strong>调试端口安全告警</strong>
          <small>{debugPortWarning}</small>
        </span>
        <span className="ekds-state is-faulted">告警</span>
      </div> : null}
      {versionNote ? <div className="ekds-row" data-ekd-unverified-version="true">
        <span className="ekds-row-label">
          <strong>版本验证状态</strong>
          <small>{`${versionNote.replace(/。$/, "")}。该官方版本不在人工验收清单内，但界面与接口兼容检测已通过，可正常使用，无需额外操作。`}</small>
        </span>
        <span className="ekds-state is-warn">自动兼容</span>
      </div> : null}
      <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>随 Kimi Code 启动自动接入</strong>
          <small>
            {status.available
              ? (status.agent.needsMigration
                ? "当前使用旧版自动接入。请关闭后重新开启，启用登录常驻。"
                : (!isWindowsLauncher && status.agent.enabled
                  ? "开启后，登录系统时会启动增强核心。关闭后仅停用下次开机自动接入，当前运行中的核心会平滑接管并保持连接。"
                  : "开启后，登录系统时会启动增强核心。像平常一样打开 Kimi Code 即可自动接入。"))
              : status.unavailableReason}
          </small>
        </span>
        <Toggle
          label="随 Kimi Code 启动自动接入"
          hideLabel
          checked={status.agent.enabled}
          disabled={busy || !status.available}
          onChange={value => void toggle(value)}
        />
      </div>
      {status.platform === "darwin" && status.agent.launcherPath ? <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>手动启动入口</strong>
          <small>{`关闭自动接入或重启电脑后，可通过聚焦搜索或访达打开 ${status.agent.launcherPath} 重新启动并接入。`}</small>
        </span>
        <span className="ekds-state is-ready">已就绪</span>
      </div> : null}
      {status.agent.legacyCorePresent ? <p className="ekds-note">检测到手工配置的旧核心登录项。如需迁移，请先开启产品的自动接入，再停用旧手工项。产品常驻核心会在已有核心退出后接管。</p> : null}
      {daily && !status.agent.enabled ? <div className="ekds-row">
        <span className="ekds-row-label">
          <strong>接入日常客户端</strong>
          <small>当前检测到的是你正在使用的客户端。接入会改变它的界面，需要你明确同意。</small>
        </span>
        <label className="ekds-check">
          <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
          我知道会改变当前界面
        </label>
      </div> : null}
      {status.agent.error ? <div className="ekds-row"><span className="ekds-row-label"><strong>后台接入状态</strong><small>{status.agent.error}</small></span></div> : null}
      {status.platform === "windows" ? <div className="ekds-row">
        <div className="ekds-row-label">
          <strong>当前接入</strong>
          <WindowsAttachStatusPanel status={status} host={host} refresh={refreshAttach} />
        </div>
      </div> : null}
    </div>
    {error ? <p className="ekds-note is-error">{error}</p> : null}

    <details className="ekds-disclosure" data-ekd-advanced-diagnostics="true">
      <summary className="ekds-disclosure-summary">
        <span className="ekds-row-label">
          <strong>高级与排查</strong>
          <small>界面热更新包、契约检测、模块、接入日志与开源许可</small>
        </span>
        <Icon name="chevronDown" size={15} className="ekds-disclosure-chevron" />
      </summary>
      <div className="ekds-disclosure-body">
        <HostUISection host={host} />

        {running || (status.last && status.platform !== "windows") ? <div className="ekds-group">
          {running ? <dl className="ekds-facts is-inset">
            <div><dt>进程号</dt><dd className="num">{status.host.pid ?? "—"}</dd></div>
            <div><dt>客户端版本</dt><dd>{detectedVersion}{versionNote ? `（${versionNote}）` : ""}</dd></div>
            <div><dt>调试开关</dt><dd>{FUSE_TEXT[status.host.fuse ?? ""] ?? "未知"}</dd></div>
            {isWindowsLauncher && status.host.debugPort ? (
              <div><dt>本机调试端口</dt><dd className="num">127.0.0.1:{status.host.debugPort}</dd></div>
            ) : (
              <div><dt>临时调试端口</dt><dd>{status.host.inspectorBusy ? "已被占用，本次不会接入" : "空闲"}</dd></div>
            )}
            {status.host.debugInstance ? <div><dt>启动参数</dt><dd>带调试参数的实例，不会自动接入</dd></div> : null}
          </dl> : null}
          {status.last && status.platform !== "windows" ? <div className="ekds-row">
            <span className="ekds-row-label">
              <strong>上次接入</strong>
              <small>{status.last.error || `已接入进程 ${status.last.hostPid ?? "—"}（客户端 ${status.last.appVersion ?? "未知版本"}）`}</small>
            </span>
            <span className={`ekds-state is-${status.last.status === "installed" ? "ready" : "faulted"}`}>{status.last.status === "installed" ? "成功" : "未接入"}</span>
          </div> : null}
        </div> : null}

        {contracts ? <section className="ekds-section" data-ekd-contracts="true">
          <div className="ekds-section-head">
            <h3>契约检测</h3>
            <button type="button" className="ekds-btn" onClick={() => void reload()}>重新检测</button>
          </div>
          <p className="ekds-note">按界面注入点与官方本地接口逐项检测，单项失效只停用对应功能，官方页探针不通过时对应内容会自动回落到本页。</p>
          {domProbes.length > 0 ? <div className="ekds-group">
            {domProbes.map(probe => <div className="ekds-row" key={probe.id} data-ekd-probe={probe.id}>
              <span className="ekds-row-label">
                <strong>{probe.label}</strong>
                <small>{probe.reason || probe.detail || (probe.status === "available" ? "检测通过" : "暂未检测")}</small>
              </span>
              <span className={`ekds-state is-${CONTRACT_STATUS_CLASS[probe.status] ?? "unknown"}`}>
                {CONTRACT_STATUS_TEXT[probe.status] ?? probe.status}
              </span>
            </div>)}
          </div> : null}
          {apiProbes.length > 0 ? <div className="ekds-group">
            {apiProbes.map(probe => <div className="ekds-row" key={probe.id} data-ekd-probe={probe.id}>
              <span className="ekds-row-label">
                <strong>{probe.label}</strong>
                <small>{probe.reason || probe.detail || (probe.status === "available" ? "接口与字段检测通过" : "暂未检测")}</small>
              </span>
              <span className={`ekds-state is-${CONTRACT_STATUS_CLASS[probe.status] ?? "unknown"}`}>
                {CONTRACT_STATUS_TEXT[probe.status] ?? probe.status}
              </span>
            </div>)}
          </div> : null}
        </section> : null}

        <section className="ekds-section">
          <h3>模块</h3>
          {modules.length === 0 ? <p className="ekds-note">还没有读到模块状态。</p> : <div className="ekds-group">
            {modules.map(module => <div className="ekds-row" key={module.id}>
              <span className="ekds-row-label"><strong>{module.id}</strong><small>{module.message || "可用"}</small></span>
              <span className={`ekds-state is-${module.state.toLowerCase()}`}>{module.state}</span>
            </div>)}
          </div>}
        </section>

        <section className="ekds-section">
          <h3>接入日志与开源许可</h3>
          <div className="ekds-group">
            <button
              type="button"
              className="ekds-row ekds-row-button"
              aria-expanded={openLog}
              onClick={() => setOpenLog(value => !value)}
            >
              <span className="ekds-row-label">
                <strong>接入日志</strong>
                <small>{log?.available ? `${byteText(log.bytes)} · ${log.note ?? "显示末尾 8 KiB，已脱敏"}` : log?.note || "正在读取"}</small>
              </span>
              <Icon name={openLog ? "chevronUp" : "chevronDown"} size={15} className="ekds-chevron" />
            </button>
            {openLog && log ? <div className="ekds-file">
              <p className="ekds-file-path"><code>{log.path}</code></p>
              {log.available
                ? <pre className="ekds-log" tabIndex={0} aria-label="接入日志末尾">{log.tail}</pre>
                : <p className="ekds-note">{log.note}</p>}
            </div> : null}
            <button
              type="button"
              className="ekds-row ekds-row-button"
              aria-expanded={openNotices}
              onClick={() => setOpenNotices(value => !value)}
            >
              <span className="ekds-row-label">
                <strong>开源许可</strong>
                <small>{notices?.available ? `${byteText(notices.bytes)} · ${notices.note ?? "显示开头 2 KiB"}` : notices?.note || "正在读取"}</small>
              </span>
              <Icon name={openNotices ? "chevronUp" : "chevronDown"} size={15} className="ekds-chevron" />
            </button>
            {openNotices && notices ? <div className="ekds-file">
              <p className="ekds-file-path"><code>{notices.path}</code></p>
              {notices.available
                ? <pre className="ekds-log" tabIndex={0} aria-label="开源许可开头">{notices.head}</pre>
                : <p className="ekds-note">{notices.note}。打包后的发行包会把完整许可放在程序同目录。</p>}
            </div> : null}
          </div>
          <p className="ekds-note">日志由后台接入器写入，内容在核心侧脱敏后才会到达这里。系统日志里仍可能有未脱敏的原始行。</p>
        </section>
      </div>
    </details>
  </div>;
}
