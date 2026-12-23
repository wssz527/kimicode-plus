import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type ExtBridgeActionResponse, type ExtBridgeModel, type ExtBridgeState, type KctMigrationReport, type KctMigrationResult, type MonitorMigrationResult, type PluginActivity, type PluginList, type PluginPlatformLimitation, type PluginPreview, type PluginRecord, type PluginUpdateItem, type PluginUpdateStatus, type PluginUpstream } from "../api";
import { pluginHostBridge, syncPluginHost } from "../plugin-runtime/host";
import { readAddonFeatures, writeAddonFeatures, type AddonFeatures, type NativeHost } from "../native";
import { Icon, type IconName } from "./Icon";
import { ActionButton, Badge, EmptyState, ErrorNotice, Field, InfoNote, Panel, SkeletonRows, StateBadge, Toggle } from "./ui";
import { PluginCredentials } from "./PluginCredentials";
import { requestWindowsReopen } from "./WindowsAttachStatus";
import { PageError } from "./Surfaces";
import { errorMessage, errorRecovery, useAction, useResource } from "../lib/useResource";
import { fmtBytes, fmtDateTime, stateLabel, stateTone } from "../lib/format";
import {
  buildCatalogGroups,
  collectOfficialCatalogItems,
  describeOfficialCatalogItem,
  isBrowserExtSpotlightDismissed,
  markBrowserExtSpotlightDismissed,
  MULTI_SESSION_FEATURE_ID,
  OFFICIAL_EXTENSION_META,
  PLUGIN_CATEGORIES,
  pluginSettingsCache,
  resetPluginSettingsCache,
  resolveExtensionMeta,
  type CatalogCardItem,
  type PluginCategoryFilter,
  type PluginStatusFilter,
} from "../lib/pluginCatalog";
import { collectPluginUpdateTargets, updatePluginsSequentially, type PluginUpdateBatchResult } from "../lib/pluginUpdates";

export {
  buildCatalogGroups,
  collectOfficialCatalogItems,
  describeOfficialCatalogItem,
  MULTI_SESSION_FEATURE_ID,
  OFFICIAL_EXTENSION_META,
  PLUGIN_CATEGORIES,
  resetPluginSettingsCache,
  resolveExtensionMeta,
};

/** Capability copy in user language. A plugin page that shows `metrics:read` to a
 * non-developer is not explaining what the plugin will actually do. */
const CAPABILITY_LABELS: Record<string, { title: string; detail: string }> = {
  "metrics:read": { title: "读取缓存与用量指标", detail: "缓存命中、Token 速度、会话用量汇总；不含会话正文。" },
  "sessions:read": { title: "读取会话列表与内容", detail: "可看到你的会话标题和消息内容。" },
  "sessions:send": { title: "向会话发送消息", detail: "会以插件身份向指定会话发送消息，并写入活动记录。" },
  "config:read": { title: "读取 Kimi Code 配置", detail: "读取本机 Kimi Code 的配置项。" },
  "config:write": { title: "修改 Kimi Code 配置", detail: "可以直接改动本机 Kimi Code 配置，每次修改都会记录。" },
  "ui:sidebar": { title: "在侧栏显示内容", detail: "在官方侧栏底部挂载插件自己的界面。" },
  "ui:settings": { title: "在增强插件页提供设置", detail: "在增强插件详情里增加一个设置子页。" },
  "ui:thinking": { title: "装饰思考内容块", detail: "可以读取并改写思考块的显示。" },
  "ui:message": { title: "装饰消息块", detail: "可以读取并改写消息块的显示。" },
  "ui:entry": { title: "在会话信息中显示入口", detail: "在会话信息的「可打开」和右侧面板列表添加快捷入口。" },
  "ui:sidebar-nav": { title: "在左侧栏显示入口", detail: "在左侧栏「新建会话」下方添加导航入口。" },
  "ui:main-area": { title: "在主聊天区打开界面", detail: "在主聊天区打开增强插件专属分栏或整页界面。" },
  "ui:right-panel": { title: "在右侧面板打开标签页", detail: "在右侧面板打开增强插件标签页。" },
  "ui:layout": { title: "调整宿主布局", detail: "可为插件界面调整侧栏和面板布局。" },
  "sessions:approve": { title: "处理会话审批", detail: "可向等待审批的会话提交批准或拒绝决定。" },
  "sessions:abort": { title: "停止会话运行", detail: "可中断指定会话的当前运行。" },
  "sessions:history": { title: "读取会话历史与审批记录", detail: "可翻页读取消息和审批记录。" },
  attachments: { title: "选择和发送附件", detail: "可选择本地文件、暂存附件并将它们发送至会话。" },
  "browser:view": { title: "控制内置浏览器视图", detail: "可在自己的浏览器视图中打开网页、导航并读取页面内容。" },
  "planner:run": { title: "运行规划器", detail: "可创建和管理规划线程、发送提示词并处理其审批。" },
  handoff: { title: "向会话交接内容", detail: "可把内容提交给已有会话或创建新的会话。" },
  commands: { title: "注册和调用增强插件命令", detail: "可注册自己的命令并调用其他增强插件公开的命令。" },
  "models:read": { title: "读取可用模型列表", detail: "读取官方已配置的模型与推理强度选项。" },
  "schedule:manage": { title: "管理定时任务", detail: "创建、启停、立即运行和删除定时任务，查看运行记录与未读状态。" },
  "ui:floating": { title: "显示悬浮层界面", detail: "在窗口顶层悬浮层展示插件组件，停用后自动回收。" },
  "ui:settings-slot": { title: "挂载到官方设置分区", detail: "在官方设置对应分区添加插件配置区，结构变化时自动回落到 KimiCode+ 设置页。" },
  "ui:composer-toolbar": { title: "在输入框工具栏添加操作", detail: "在官方聊天输入框工具栏中显示插件快捷操作。" },
  "ui:provider-form": { title: "扩展模型供应商表单", detail: "在官方模型供应商配置表单中注入增强字段与操作。" },
  "recovery:manage": { title: "管理额度恢复与自动续跑", detail: "查看和监听额度恢复状态，并在条件满足时触发检查。" },
  "accounts:read": { title: "读取账号与额度状态", detail: "查看多账号列表、活跃状态与额度余量。" },
  "accounts:manage": { title: "切换账号与管理待切号队列", detail: "发起切号预检、切换账号或取消挂起的切号任务。" },
  "mcp:probe": { title: "检测 MCP 服务连通性", detail: "对已配置的 MCP 服务发起诊断与连通测试。" },
  "automation:manage": { title: "管理自动化策略", detail: "读取和调整空闲保活、续跑等自动化策略。" },
  "config:agent:write": { title: "修改智能体与子代理配置", detail: "调整子代理超时与步数上限、权限规则等智能体相关配置。" },
  "models:write": { title: "修改模型配置", detail: "更新供应商下的模型参数与能力配置。" },
  "storage:blob": { title: "使用增强插件二进制文件存储", detail: "在配额隔离目录内读写图片、音频等插件私有二进制资源。" },
  "ui:hud": { title: "打开置顶迷你监视条", detail: "打开悬浮置顶的迷你监视窗口展示会话态势与快捷审批。" },
  "workspace:read": { title: "只读检查 Git 工作树与文件冲突", detail: "只读查询当前仓库的 Git worktree 列表与跨会话改动文件重叠情况，不修改仓库。" },
  "extbridge:manage": { title: "管理浏览器扩展桥接", detail: "启停本机扩展代理端口、安装或卸载仅限 agent-gw.kimi.com 的本机证书，以及配置系统自动分流（PAC）。" },
  storage: { title: "读写插件本地数据", detail: "仅该插件可读写的隔离本地键值数据。" },
};

export function capabilityLabel(name: string): { title: string; detail: string } {
  if (name === "net:https") {
    return { title: "高风险 · 访问任意公网 HTTPS 服务", detail: "插件可经核心代理向公网 HTTPS 端点发送内容。配置自定义端点之前，请确认接收方可信。" };
  }
  if (name.startsWith("net:")) {
    const host = name.slice(4);
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return { title: "高风险 · 访问本机服务", detail: `插件可经核心代理连接 ${host} 上的端口。配置端点之前，请确认对应服务可信。` };
    }
    return { title: `访问 ${host}`, detail: `经核心代理访问 ${host} 的网络请求；其他主机一律拒绝。` };
  }
  if (name.startsWith("credentials:")) {
    const ref = name.slice("credentials:".length);
    return { title: `使用凭据 ${ref}`, detail: "在出站请求中由核心注入凭据明文，增强插件本身拿不到明文。" };
  }
  return CAPABILITY_LABELS[name] ?? { title: name, detail: "未识别的能力，请核对增强插件清单。" };
}

function CapabilityTitle({ name, privileged }: { name: string; privileged: readonly string[] }) {
  return (
    <span className="plugin-capability-title">
      <strong>{capabilityLabel(name).title}</strong>
      {privileged.includes(name) ? <Badge tone="warn">高权限</Badge> : null}
    </span>
  );
}

function CapabilityPlatformNotes({ name, limitations }: { name: string; limitations?: PluginPlatformLimitation[] }) {
  return limitations?.filter(item => item.capability === name).map(item => (
    <span className="capability-detail" key={item.feature}>
      <Badge tone="warn">需重新打开 Kimi Code</Badge> {item.message}
    </span>
  ));
}

function WindowsPluginReopen({ host }: { host: NativeHost | null }) {
  const action = useAction<{ reopening: boolean }>();
  const [reopening, setReopening] = useState(false);
  useEffect(() => {
    if (!reopening) return;
    const timeout = window.setTimeout(() => setReopening(false), 25_000);
    return () => window.clearTimeout(timeout);
  }, [reopening]);
  async function reopen() {
    const result = await action.run(() => requestWindowsReopen(host));
    if (result?.reopening) setReopening(true);
  }
  return <InfoNote tone="warn">
    <p>需要从 KimiCode+ 入口重新打开 Kimi Code。会话运行中请先等它结束。</p>
    <ActionButton onClick={() => void reopen()} busy={action.busy} disabled={reopening}>
      {reopening ? "正在重新打开…" : "立即重新打开"}
    </ActionButton>
    {action.error ? <p role="alert">{errorMessage(action.error)}</p> : null}
  </InfoNote>;
}

function PluginUpstreamInfo({ upstream }: { upstream: PluginUpstream & { upstream?: string } }) {
  const { upstreamRepo, upstreamUrl, upstreamCommit, upstreamLicense } = upstream;
  if (!upstreamRepo && !upstreamUrl && !upstreamCommit && !upstreamLicense) {
    return upstream.upstream ? <p className="panel-note">上游仓库及许可信息 · {upstream.upstream}</p> : null;
  }
  return (
    <div className="plugin-upstream">
      {upstreamRepo || upstreamUrl ? <p className="panel-note">基于上游开源仓库改编适配</p> : null}
      <dl className="rail-facts">
        {upstreamRepo || upstreamUrl ? (
          <div>
            <dt>上游仓库</dt>
            <dd>
              {upstreamUrl ? <a href={upstreamUrl} target="_blank" rel="noopener noreferrer">{upstreamRepo || upstreamUrl}</a> : upstreamRepo}
            </dd>
          </div>
        ) : null}
        {upstreamCommit ? <div><dt>基线 commit</dt><dd><code title={upstreamCommit}>{upstreamCommit.slice(0, 8)}</code></dd></div> : null}
        {upstreamLicense ? <div><dt>上游许可证</dt><dd>{upstreamLicense}</dd></div> : null}
      </dl>
    </div>
  );
}

function PluginLegalFiles({ plugin }: { plugin: PluginRecord }) {
  const [open, setOpen] = useState<"license" | "notice" | null>(null);
  const regionId = useId();
  // The version and update timestamp are part of the cache identity: after a hot
  // update the same plugin id and install time describe different files, and an
  // expanded LICENSE must show the new text instead of the previous one.
  const revision = `${plugin.version}/${plugin.updatedAt ?? ""}`;
  const legal = useResource(`plugins/legal/${plugin.id}/${plugin.installedAt ?? ""}/${revision}`, () => api.pluginLegal(plugin.id), { enabled: open !== null });
  const notice = open === "notice";
  const text = notice ? legal.data?.noticeText : legal.data?.licenseText;
  const truncated = notice ? legal.data?.noticeTruncated : legal.data?.licenseTruncated;
  const filename = notice ? legal.data?.noticeFile || "NOTICE" : "LICENSE";
  return (
    <div className="plugin-legal">
      <div className="inline-actions">
        <ActionButton aria-expanded={open === "license"} aria-controls={regionId} onClick={() => setOpen(open === "license" ? null : "license")}>
          查看 LICENSE
        </ActionButton>
        {plugin.hasNotice ? (
          <ActionButton aria-expanded={notice} aria-controls={regionId} onClick={() => setOpen(notice ? null : "notice")}>
            查看 NOTICE
          </ActionButton>
        ) : null}
      </div>
      <div id={regionId} hidden={!open}>
        {open ? (
          legal.loading ? <SkeletonRows rows={2} cols={1} /> : legal.error ? (
            <>
              <ErrorNotice message={errorMessage(legal.error)} />
              <ActionButton icon="refresh" onClick={legal.reload}>重新读取</ActionButton>
            </>
          ) : text ? (
            <>
              {truncated ? <p className="panel-note">{filename} 超过 128 KiB，此处显示文件开头。</p> : null}
              <pre className="plugin-legal-text" tabIndex={0} aria-label={filename}>{text}</pre>
            </>
          ) : <p className="panel-note">{filename} 没有可显示的内容。</p>
        ) : null}
      </div>
    </div>
  );
}

/** The bundled KCT adapter, whose enable is gated by the standalone handover. */
const KCT_PLUGIN_ID = "kimicode-plus.kct";

/** The bundled Monitor panel, gated by the standalone desktop patch handover. */
const MONITOR_PLUGIN_ID = "kimicode-plus.monitor";

function canQuickToggle(plugin: PluginRecord): boolean {
  return plugin.state !== "UNINSTALLED" && plugin.state !== "CORRUPT" && Boolean(plugin.compatible || plugin.enabled);
}

function canStartQuickToggle(input: {
  pluginId: string;
  quickBusyIds: ReadonlySet<string> | readonly string[];
  updatingPluginId: string | null;
}): boolean {
  const busy = "has" in input.quickBusyIds
    ? input.quickBusyIds.has(input.pluginId)
    : input.quickBusyIds.includes(input.pluginId);
  return !busy && input.updatingPluginId !== input.pluginId;
}

function isPluginToggleDisabled(input: {
  pluginId: string;
  enabled: boolean;
  safeMode: boolean;
  quickBusyIds: readonly string[];
  updatingPluginId: string | null;
  detailBusyForPlugin?: boolean;
}): boolean {
  return (
    input.quickBusyIds.includes(input.pluginId)
    || input.updatingPluginId === input.pluginId
    || Boolean(input.detailBusyForPlugin)
    || (!input.enabled && input.safeMode)
  );
}

function createDeferredPluginRefreshController(deps: {
  isBusy: () => boolean;
  reloadPlugins: () => unknown;
  reloadUpdates: () => unknown;
}): {
  notify(withUpdates: boolean): void;
  flushIfIdle(): void;
  hasPending(): boolean;
} {
  let pendingPlugins = false;
  let pendingUpdates = false;
  const run = (needPlugins: boolean, needUpdates: boolean) => {
    if (needPlugins) void deps.reloadPlugins();
    if (needUpdates) void deps.reloadUpdates();
  };
  return {
    notify(withUpdates: boolean) {
      if (deps.isBusy()) {
        pendingPlugins = true;
        if (withUpdates) pendingUpdates = true;
        return;
      }
      const needUpdates = withUpdates || pendingUpdates;
      pendingPlugins = false;
      pendingUpdates = false;
      run(true, needUpdates);
    },
    flushIfIdle() {
      if (deps.isBusy() || (!pendingPlugins && !pendingUpdates)) return;
      const needPlugins = pendingPlugins;
      const needUpdates = pendingUpdates;
      pendingPlugins = false;
      pendingUpdates = false;
      run(needPlugins, needUpdates);
    },
    hasPending() {
      return pendingPlugins || pendingUpdates;
    },
  };
}
export { createDeferredPluginRefreshController };

function isMigrationGate(error: unknown): boolean {
  return error instanceof ApiError && error.code === "PLUGIN_MIGRATION_REQUIRED";
}

const ACTIVITY_LABELS: Record<string, string> = {
  INSTALL: "安装",
  ENABLE: "启用",
  DISABLE: "停用",
  UNINSTALL: "卸载",
  UPGRADE: "升级",
  RESTORE: "恢复",
  LOG: "运行日志",
  ERROR: "插件日志",
  SESSIONS_SEND: "发送会话",
  CONFIG_WRITE: "修改配置",
  NETWORK: "网络请求",
  CORRUPT: "异常停用",
  VERSION_BLOCKED: "版本门禁",
  ENABLE_BLOCKED: "门禁拦截",
  SAFE_MODE: "安全模式",
  CREDENTIAL: "凭据",
};

const PLAIN_STATE: Record<string, string> = {
  ENABLED: "已启用",
  DISABLED: "已停用",
  BLOCKED: "已阻止启用",
  FAULTED: "出错",
  CORRUPT: "文件异常",
  INCOMPATIBLE: "未在此版本验证",
  UNINSTALLED: "已卸载",
};

const FAULT_REASONS: Record<string, string> = {
  PLUGIN_ACTIVATION_FAILED: "增强插件启动失败",
  PLUGIN_MOUNT_FAILED: "增强插件界面挂载失败",
  PLUGIN_DECORATE_FAILED: "增强插件装饰宿主内容失败",
  PLUGIN_EVENT_FAILED: "增强插件处理事件失败",
  PLUGIN_EVENT_POLL_FAILED: "增强插件事件订阅中断",
  PLUGIN_SETTINGS_FAILED: "增强插件设置页加载失败",
  RENDERER_ERROR: "增强插件运行时报错",
};

function describeFault(reason: string): { title: string; detail: string; code: string | null } {
  const trimmed = reason.trim();
  const match = /^([A-Z][A-Z0-9_]{2,}):\s*([\s\S]*)$/.exec(trimmed);
  if (!match) {
    return { title: trimmed || "增强插件已停止", detail: trimmed, code: null };
  }
  const code = match[1] ?? "";
  const detail = (match[2] ?? "").trim() || trimmed;
  return {
    title: FAULT_REASONS[code] ?? "增强插件已停止",
    detail,
    code: code || null,
  };
}

function PluginFaultNotice({ reason }: { reason: string }) {
  const fault = describeFault(reason);
  return (
    <div className="notice notice-error" role="alert">
      <Icon name="alert" size={18} />
      <div className="notice-copy">
        <strong>{fault.title}</strong>
        {fault.detail && fault.detail !== fault.title ? <p>{fault.detail}</p> : null}
        <p className="notice-recovery">增强插件已停用。修正文件或更换增强插件后可以重新启用。</p>
        {fault.code ? (
          <details className="notice-diagnostics">
            <summary>诊断信息</summary>
            <code>{reason}</code>
          </details>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Hosts a plugin's own settings module. The page owns the container and the
 * lifetime: switching detail, disabling, uninstalling or leaving the panel all
 * dispose the renderer-side release, which empties the container.
 *
 * The bridge exists only inside the native host. In a plain web page there is no
 * plugin runtime, so the panel explains that instead of rendering nothing.
 */
function PluginSettingsPanel({
  plugin,
  onRevisionMismatch,
}: {
  plugin: PluginRecord;
  onRevisionMismatch?: () => Promise<unknown> | void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onRevisionMismatchRef = useRef(onRevisionMismatch);
  onRevisionMismatchRef.current = onRevisionMismatch;
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "failed">("loading");
  const stateRef = useRef(state);
  stateRef.current = state;
  const [message, setMessage] = useState("");
  const [retrySeq, setRetrySeq] = useState(0);
  const capabilitiesKey = (plugin.capabilities ?? []).join(",");

  useEffect(() => {
    const bridge = pluginHostBridge();
    const element = hostRef.current;
    if (!bridge || !element) {
      setState("unavailable");
      return;
    }
    const controller = new AbortController();
    let released = false;
    let dispose: (() => void) | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    setState("loading");
    setMessage("");
    bridge
      .mountSettings(plugin.id, element, {
        signal: controller.signal,
        version: plugin.version,
        updatedAt: plugin.updatedAt,
        capabilities: plugin.capabilities,
      })
      .then(release => {
        if (released || controller.signal.aborted) {
          release();
          return;
        }
        dispose = release;
        setState("ready");
      })
      .catch(error => {
        if (released || controller.signal.aborted) return;
        const code = (error as { code?: string } | null)?.code;
        const reload = onRevisionMismatchRef.current;
        if (code === "PLUGIN_REVISION_MISMATCH" && reload) {
          const fallbackMessage = error instanceof Error ? error.message : String(error);
          Promise.resolve()
            .then(() => reload())
            .catch(() => {})
            .finally(() => {
              if (released || controller.signal.aborted) return;
              fallbackTimer = setTimeout(() => {
                fallbackTimer = null;
                if (released || controller.signal.aborted) return;
                setState("failed");
                setMessage(fallbackMessage);
              }, 50);
            });
          return;
        }
        setState("failed");
        setMessage(error instanceof Error ? error.message : String(error));
      });
    return () => {
      released = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      controller.abort();
      dispose?.();
    };
  }, [plugin.id, plugin.version, plugin.updatedAt, capabilitiesKey, retrySeq]);

  useEffect(() => {
    const bridge = pluginHostBridge();
    if (!bridge?.subscribe) return;
    let active = true;
    let recovering = false;
    let sawDisabled = false;
    let lastTriggeredRev = "";
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = bridge.subscribe(() => {
      if (!active || recovering) return;
      const latest = bridge.list?.()?.find(item => item.id === plugin.id);
      if (!latest || !latest.enabled) {
        sawDisabled = true;
        lastTriggeredRev = "";
        return;
      }
      const latestCaps = Array.isArray(latest.capabilities) ? latest.capabilities.join(",") : capabilitiesKey;
      const revisionChanged = Boolean(
        (latest.version && latest.version !== plugin.version)
        || (latest.updatedAt && latest.updatedAt !== plugin.updatedAt)
        || latestCaps !== capabilitiesKey,
      );
      const latestRev = `${latest.version || plugin.version}|${latest.updatedAt || plugin.updatedAt}|${latestCaps}`;
      if (revisionChanged) {
        if (lastTriggeredRev === latestRev) return;
        lastTriggeredRev = latestRev;
        sawDisabled = false;
      } else {
        if (!sawDisabled || stateRef.current !== "failed") return;
        sawDisabled = false;
      }
      recovering = true;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      setState("loading");
      setMessage("");
      const reload = onRevisionMismatchRef.current;
      Promise.resolve()
        .then(() => reload?.())
        .catch(() => {})
        .finally(() => {
          recovering = false;
          if (!active) return;
          if (!revisionChanged) {
            setRetrySeq(v => v + 1);
            return;
          }
          fallbackTimer = setTimeout(() => {
            fallbackTimer = null;
            if (!active) return;
            setState("failed");
            setMessage("插件版本已更新，请重新打开设置页");
          }, 50);
        });
    });
    return () => {
      active = false;
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
      unsubscribe();
    };
  }, [plugin.id, plugin.version, plugin.updatedAt, capabilitiesKey]);

  return (
    <section className="plugin-settings-section" aria-label="增强插件设置">
      <div className="plugin-section-head">
        <h3>设置</h3>
      </div>
      {state === "unavailable" ? (
        <p className="panel-note">增强插件设置只在 Kimi Code 宿主内可用。当前页面没有运行增强插件运行时。</p>
      ) : state === "loading" ? (
        <SkeletonRows rows={2} cols={1} />
      ) : state === "failed" ? (
        <ErrorNotice message={message || "增强插件设置页加载失败。"} recovery="停用再启用增强插件后重试；仍然失败时检查增强插件文件是否为最新版本。" />
      ) : null}
      <div className="ekdp-settings-mount" ref={hostRef} hidden={state !== "ready"} />
    </section>
  );
}

function resolveKctMigrationView(input: {
  report: KctMigrationReport | null;
  confirmResult: KctMigrationResult | null;
  confirmReportSnapshot: KctMigrationReport | null;
  pluginEnabled: boolean;
  loading: boolean;
  hasError: boolean;
}): {
  state: KctMigrationReport | null;
  mode: "hidden" | "loading" | "error" | "confirm" | "migrated";
  reappeared: boolean;
  showConfirmMessage: boolean;
} {
  const hasFreshReport =
    input.report !== null &&
    (!input.confirmResult || input.report !== input.confirmReportSnapshot);
  const state = hasFreshReport
    ? input.report
    : (input.confirmResult?.report ?? input.report ?? null);

  if (!state) {
    if (input.pluginEnabled) {
      return { state: null, mode: "hidden", reappeared: false, showConfirmMessage: false };
    }
    if (input.loading) {
      return { state: null, mode: "loading", reappeared: false, showConfirmMessage: false };
    }
    if (input.hasError) {
      return { state: null, mode: "error", reappeared: false, showConfirmMessage: false };
    }
    return { state: null, mode: "hidden", reappeared: false, showConfirmMessage: false };
  }

  if (state.needsConfirmation) {
    return {
      state,
      mode: "confirm",
      reappeared: Boolean(state.migrated),
      showConfirmMessage: false,
    };
  }
  if (input.pluginEnabled) {
    return { state, mode: "hidden", reappeared: false, showConfirmMessage: false };
  }
  if (state.migrated) {
    return {
      state,
      mode: "migrated",
      reappeared: false,
      showConfirmMessage: Boolean(input.confirmResult?.message),
    };
  }
  return { state, mode: "hidden", reappeared: false, showConfirmMessage: false };
}

function bindKctMigrationReload(
  win: Pick<Window, "addEventListener" | "removeEventListener">,
  doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">,
  reload: () => void,
): () => void {
  const onFocus = () => {
    reload();
  };
  const onVisibilityChange = () => {
    if (doc.visibilityState === "visible") reload();
  };
  win.addEventListener("focus", onFocus);
  doc.addEventListener("visibilitychange", onVisibilityChange);
  return () => {
    win.removeEventListener("focus", onFocus);
    doc.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

/**
 * The handover from the standalone KCT extension. It is a core route rather than
 * a plugin route so it stays available both while the adapter is blocked and if
 * the standalone launchd loader reappears after an earlier migration.
 */
function KctMigrationPanel({ pluginEnabled = false, onMigrated }: { pluginEnabled?: boolean; onMigrated?: () => void }) {
  const report = useResource("plugins/kct/migration", () => api.plugins.kctMigration());
  const action = useAction<KctMigrationResult>();
  const [confirmState, setConfirmState] = useState<{
    result: KctMigrationResult;
    reportSnapshot: KctMigrationReport | null;
  } | null>(null);
  const prevPluginEnabled = useRef(pluginEnabled);

  useEffect(() => bindKctMigrationReload(window, document, report.reload), [report.reload]);

  useEffect(() => {
    if (prevPluginEnabled.current === pluginEnabled) return;
    prevPluginEnabled.current = pluginEnabled;
    report.reload();
  }, [pluginEnabled, report.reload]);

  const view = resolveKctMigrationView({
    report: report.data,
    confirmResult: confirmState?.result ?? null,
    confirmReportSnapshot: confirmState?.reportSnapshot ?? null,
    pluginEnabled,
    loading: report.loading,
    hasError: Boolean(report.error),
  });
  const state = view.state;

  async function confirm() {
    const snapshotBeforeConfirm = report.data;
    const done = await action.run(() => api.plugins.confirmKctMigration());
    if (done) {
      setConfirmState({ result: done, reportSnapshot: snapshotBeforeConfirm });
      report.reload();
      onMigrated?.();
    }
  }

  if (view.mode === "loading") {
    return (
      <Panel title="独立版迁移">
        <SkeletonRows rows={2} cols={1} />
      </Panel>
    );
  }
  if (view.mode === "error") {
    return (
      <Panel title="独立版迁移">
        <ErrorNotice
          message={errorMessage(report.error)}
          recovery="增强插件在完成迁移前不能启用。稍后重试；仍然失败时确认核心服务正在运行。"
        />
      </Panel>
    );
  }
  if (view.mode === "hidden") {
    return null;
  }

  return (
    <Panel title={view.mode === "confirm" ? (view.reappeared ? "重新检测到独立版 KCT" : "先停用独立版 KCT") : "独立版迁移"}>
      {view.mode === "confirm" ? (
        <>
          <p>
            {view.reappeared
              ? `检测到独立版 KCT 后台加载器重新出现${state?.migratedAt ? `（上次迁移于 ${fmtDateTime(state.migratedAt)}）` : ""}。它和这个增强插件都会改写思考内容，请再次确认停用以避免同一段内容被重复翻译注入。`
              : "检测到独立版 KCT 仍在后台运行。它和这个增强插件都会改写思考内容，两套同时工作会让同一段内容被注入两次。确认迁移后，核心会停用它的后台加载器，并把目标语言和翻译服务带过来。"}
          </p>
          <dl className="rail-facts">
            <div>
              <dt>后台加载器</dt>
              <dd className="num">{state?.plistPresent ? "已安装，下次登录会启动" : "未安装启动项"}</dd>
            </div>
            <div>
              <dt>数据目录</dt>
              <dd className="num">{state?.dataDirPresent ? state.dataDir : "不存在"}</dd>
            </div>
            <div>
              <dt>将迁移的设置</dt>
              <dd>
                {Object.keys(state?.settings ?? {}).length === 0
                  ? "没有可迁移的公共设置"
                  : Object.entries(state?.settings ?? {})
                      .map(([key, value]) => `${key === "targetLanguage" ? "目标语言" : "翻译服务"} ${value}`)
                      .join("、")}
              </dd>
            </div>
          </dl>
          <InfoNote tone="warn">
            <p>迁移只停用 com.user.kimi-cot-translate.runtime 这一个启动项，不会删除独立版的文件和数据。密钥不会迁移：独立版的密钥在它自己的界面里，本增强插件需要重新保存。</p>
          </InfoNote>
          <div className="inline-actions">
            <ActionButton variant="primary" icon="check" onClick={() => void confirm()} busy={action.busy}>
              {view.reappeared ? "确认停用独立版加载器" : "确认迁移并停用独立版"}
            </ActionButton>
            <ActionButton variant="quiet" onClick={report.reload} busy={report.loading}>
              重新检测
            </ActionButton>
          </div>
          <p className="panel-note">
            {pluginEnabled
              ? "当前增强插件已启用。若不立即停用独立版加载器，两套扩展可能同时注入同一段思考内容。"
              : "不确认也可以：增强插件保持停用，独立版继续工作，两边不会同时注入。"}
          </p>
        </>
      ) : (
        <>
          <p className="panel-note">
            独立版的后台加载器已停用{state?.migratedAt ? `（${fmtDateTime(state.migratedAt)}）` : ""}。继续使用这里的增强插件即可，思考内容只会被注入一次。
          </p>
          {state?.dataDirPresent ? (
            <p className="panel-note">
              独立版的历史数据仍保留在 <code>{state.dataDir}</code>，增强插件不会读取它。确认不再需要后可以自行删除。
            </p>
          ) : null}
          <div className="inline-actions">
            <ActionButton variant="quiet" onClick={report.reload} busy={report.loading}>
              重新检测
            </ActionButton>
          </div>
        </>
      )}
      {action.error ? (
        <ErrorNotice
          message={errorMessage(action.error)}
          recovery="独立版没有被改动。排除原因后可以再次确认；这个操作可以安全重复。"
          onDismiss={action.clearError}
        />
      ) : null}
      {view.showConfirmMessage && confirmState?.result.message ? <p className="panel-note">{confirmState.result.message}</p> : null}
      {state?.detail ? <p className="panel-note">{state.detail}</p> : null}
    </Panel>
  );
}

/**
 * The handover from the standalone kimi-code-monitor desktop patch. The patch
 * injects its own sidebar panel into Kimi Code's `desktop-dist`; enabling the
 * bundled plugin while it is still in place would mount two panels. The restore
 * is a core route because the plugin is blocked while the patch exists.
 */
function MonitorMigrationPanel({ show, onMigrated }: { show: boolean; onMigrated?: () => void }) {
  const report = useResource("plugins/monitor/migration", () => api.plugins.monitorMigration(), { enabled: show });
  const action = useAction<MonitorMigrationResult>();
  const [result, setResult] = useState<MonitorMigrationResult | null>(null);

  if (!show) return null;
  const state = result?.report ?? report.data ?? null;
  const needsConfirmation = Boolean(state?.needsConfirmation);
  const migrated = Boolean(state?.migrated);

  async function confirm() {
    const done = await action.run(() => api.plugins.confirmMonitorMigration());
    if (done) {
      setResult(done);
      report.reload();
      onMigrated?.();
    }
  }

  if (report.loading && !state) {
    return (
      <Panel title="独立版 Monitor 迁移">
        <SkeletonRows rows={2} cols={1} />
      </Panel>
    );
  }
  if (report.error && !state) {
    return (
      <Panel title="独立版 Monitor 迁移">
        <ErrorNotice
          message={errorMessage(report.error)}
          recovery="增强插件在确认迁移前不能启用。稍后重试；仍然失败时确认核心服务正在运行。"
        />
      </Panel>
    );
  }
  if (!needsConfirmation && !migrated) {
    return null;
  }

  return (
    <Panel title={migrated ? "独立版 Monitor 迁移" : "先卸载独立版 Monitor 补丁"}>
      {migrated ? (
        <>
          <p className="panel-note">
            {result?.message || "独立版 Kimi Code Monitor 的桌面补丁已卸载"}
            {state?.migratedAt ? `（${fmtDateTime(state.migratedAt)}）` : ""}。原始的 <code>index.html</code> 已经恢复，
            <code>kcm/</code> 目录也已删除，现在可以启用这个增强插件。
          </p>
          <InfoNote tone="warn">
            <p>
              如果旧窗口里已经加载过独立版侧栏面板，请按 <kbd>Cmd+R</kbd>（Windows 为 <kbd>Ctrl+R</kbd>）重新载入 Kimi Code，
              再启用「Monitor」，避免侧栏同时出现两个面板。
            </p>
          </InfoNote>
        </>
      ) : (
        <>
          <p>
            检测到独立版 <code>kimi-code-monitor</code> 的桌面补丁仍在 Kimi Code 的 <code>desktop-dist</code> 中：
            <code>kcm/</code> 仍在，<code>index.html</code> 仍会加载它的 <code>kcm/loader.js</code>。这个增强插件和独立版都会向侧栏
            注入 Monitor 面板，两套同时存在会看到两个重叠的面板。确认后会还原原始 <code>index.html</code> 并删除 <code>kcm/</code>。
          </p>
          <dl className="rail-facts">
            <div>
              <dt>桌面目录</dt>
              <dd className="num">{state?.distDir || "未找到"}</dd>
            </div>
            <div>
              <dt>独立版载荷</dt>
              <dd className="num">{state?.payloadPresent ? state.payloadDir : "不在了"}</dd>
            </div>
            <div>
              <dt>原始页面备份</dt>
              <dd className="num">{state?.backupPresent ? state.backupPath : "没有 index.html.bak-kcm，将只清理补丁标记"}</dd>
            </div>
          </dl>
          <InfoNote tone="warn">
            <p>卸载只还原 Kimi Code 的桌面页面并删除补丁载荷，不会删除独立版自己的数据目录，也不会改动这个增强插件的设置。</p>
          </InfoNote>
          <div className="inline-actions">
            <ActionButton variant="primary" icon="check" onClick={() => void confirm()} busy={action.busy}>
              停用并卸载独立版 Monitor 补丁
            </ActionButton>
            <ActionButton variant="quiet" onClick={report.reload} busy={report.loading}>
              重新检测
            </ActionButton>
          </div>
          <p className="panel-note">不确认也可以：增强插件保持停用，独立版继续工作，两边不会同时显示。</p>
        </>
      )}
      {action.error ? (
        <ErrorNotice
          message={errorMessage(action.error)}
          recovery="独立版补丁没有被改动。排除原因后可以再次确认；这个操作可以安全重复。"
          onDismiss={action.clearError}
        />
      ) : null}
      {!migrated && result?.message ? <p className="panel-note">{result.message}</p> : null}
      {state?.detail ? <p className="panel-note">{state.detail}</p> : null}
    </Panel>
  );
}

const SCHEDULER_PLUGIN_ID = "kimicode-plus.scheduler";
const BROWSER_EXT_PLUGIN_ID = "kimicode-plus.browser-ext";
const PENDING_PLUGIN_FOCUS_KEY = "ekd.pendingPluginFocus";

const EXT_BRIDGE_ERROR_MESSAGES: Record<string, string> = {
  sysproxy_read_failed: "读取系统分流设置失败，请检查网络服务后重试。",
  sysproxy_busy: "另一项系统分流操作正在进行，请在它完成后重试。",
  sysproxy_owner_changed: "系统分流已由另一款应用接管，请确认切回或稍后重试。",
  ext_bridge_rollback_failed: "设置保存失败且未能完整恢复，请核对监听端口和系统分流。",
  cert_install_cancelled: "你已取消系统证书安装授权。",
  cert_install_failed: "安装本机专用证书失败，请重试或检查系统权限。",
  cert_trust_unsupported_platform: "当前系统不支持自动安装根证书，请手动信任本机证书。",
  cert_not_trusted: "本机专用证书尚未受系统信任，请先完成证书安装。",
  sysproxy_apply_cancelled: "你已取消系统分流（PAC）配置授权。",
  sysproxy_apply_failed: "配置系统自动分流失败，请检查网络设置或在详情页改用手动分流规则。",
  sysproxy_conflict_pac: "检测到系统正在使用其他自动代理脚本（PAC），未覆盖原规则；请进入详情页查看手动分流规则。",
  sysproxy_no_network_service: "未找到活跃的系统网络接口，请确认已联网后重试。",
  sysproxy_unsupported_platform: "当前系统不支持自动写入系统 PAC，请进入详情页查看手动分流规则。",
  ext_bridge_port_in_use: "监听端口已被占用，请在详情页更换其他端口（如 28768）。",
  ext_bridge_unavailable: "浏览器扩展桥接引擎尚未就绪，请重启 KimiCode+ 核心后重试。",
  SAFE_MODE: "当前处于安全模式，已暂停浏览器扩展桥接操作。",
};

function formatExtBridgeSetupError(cause: unknown): string {
  const raw = errorMessage(cause) || (typeof cause === "string" ? cause : "");
  const trimmed = raw.trim();
  if (!trimmed) return "开启浏览器扩展桥接失败，请稍后重试。";
  if (EXT_BRIDGE_ERROR_MESSAGES[trimmed]) return EXT_BRIDGE_ERROR_MESSAGES[trimmed];
  for (const [code, text] of Object.entries(EXT_BRIDGE_ERROR_MESSAGES)) {
    if (trimmed.includes(code)) return text;
  }
  return trimmed;
}

function cleanExtModelDisplayName(model: ExtBridgeModel): string {
  let name = String(model.displayName || model.id || "").trim();
  const slash = name.indexOf("/");
  if (slash > 0 && slash < name.length - 1 && !/\s/.test(name.slice(0, slash))) {
    name = name.slice(slash + 1).trim();
  }
  return name || String(model.id || "");
}

function isExtBridgePlugin(plugin: Pick<PluginRecord, "id" | "capabilities">): boolean {
  return plugin.id === BROWSER_EXT_PLUGIN_ID || (plugin.capabilities ?? []).includes("extbridge:manage");
}

function isExtBridgeReady(state: ExtBridgeState | null): boolean {
  if (!state?.enabled || !state.runtime?.running || !state.runtime?.cert?.trusted) return false;
  if (state.runtime?.systemProxy?.siblingOwner) return false;
  if (state.autoSystemProxy === false) return true;
  return Boolean(state.runtime?.systemProxy?.active || state.runtime?.systemProxy?.conflictPac);
}

interface SchedulerAttachPromptState {
  pluginName: string;
  platform: string;
  autoAttachKind: string;
  available: boolean;
  unavailableReason: string;
  dailyInstance: boolean;
}

interface PluginToast {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

function PluginModal({
  title,
  subtitle,
  icon = "plugins",
  tone = "default",
  wide = false,
  busy = false,
  onClose,
  onConfirm,
  confirmDisabled = false,
  dataAttr,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
  tone?: "default" | "danger";
  wide?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm?: () => void;
  confirmDisabled?: boolean;
  dataAttr?: Record<string, string>;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (!busy) {
          event.preventDefault();
          onClose();
        }
        return;
      }
      if (event.key === "Enter" && onConfirm && !busy && !confirmDisabled) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName?.toUpperCase() ?? "";
        if (tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
        if (tag === "INPUT" && (target as HTMLInputElement).type === "checkbox") return;
        event.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, confirmDisabled, onClose, onConfirm]);

  return (
    <div
      className="plugin-modal-backdrop"
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={cardRef}
        className={`plugin-modal-card${wide ? " is-wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        {...dataAttr}
      >
        <div className="plugin-modal-head">
          <span className={`plugin-modal-icon ${tone === "danger" ? "is-danger" : ""}`} aria-hidden="true">
            <Icon name={icon} size={17} />
          </span>
          <div className="plugin-modal-heading">
            <h3>{title}</h3>
            {subtitle ? <span className="plugin-modal-sub">{subtitle}</span> : null}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface PluginSettingsProps {
  /** Native host bridge for local package picking and scheduler auto-attach. */
  host?: NativeHost | null;
  /** Notifies the host settings surface when entering or leaving a single-plugin detail subpage. */
  onDetailChange?: (active: boolean) => void;
}

export function PluginSettings({ host = null, onDetailChange }: PluginSettingsProps) {
  const plugins = useResource("plugins/list", () => api.plugins.list());
  const updates = useResource("plugins/updates", () => api.plugins.updates());
  const [selected, setSelected] = useState<string | null>(null);
  const returnToRef = useRef<string | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const [flash, setFlash] = useState<PluginToast | null>(null);
  const [statusFilter, setStatusFilter] = useState<PluginStatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<PluginCategoryFilter>("all");
  const [addonFeatures, setAddonFeatures] = useState<AddonFeatures | null>(pluginSettingsCache.features);
  const [featureBusy, setFeatureBusy] = useState(false);
  const [featureConfirmOpen, setFeatureConfirmOpen] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [installPath, setInstallPath] = useState("");
  const [installError, setInstallError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PluginPreview | null>(null);
  const [granted, setGranted] = useState<string[]>([]);
  const [reconfirmGrants, setReconfirmGrants] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [pickerBusy, setPickerBusy] = useState<"directory" | "zip" | null>(null);
  const [confirmPrivileged, setConfirmPrivileged] = useState(false);
  const [confirmForce, setConfirmForce] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [autoAttachPrompt, setAutoAttachPrompt] = useState<SchedulerAttachPromptState | null>(null);
  const [autoAttachBusy, setAutoAttachBusy] = useState(false);
  const [autoAttachConsent, setAutoAttachConsent] = useState(false);
  const [autoAttachError, setAutoAttachError] = useState<string | null>(null);
  const action = useAction<PluginRecord | { id: string; uninstalled: boolean }>();
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [quickBusyIds, setQuickBusyIds] = useState<string[]>([]);
  const quickBusyRef = useRef<Set<string>>(new Set());
  const syncCountRef = useRef(0);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [updateSnapshot, setUpdateSnapshot] = useState<PluginUpdateStatus | null>(pluginSettingsCache.updates);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [updatingPluginId, setUpdatingPluginId] = useState<string | null>(null);
  const [batchUpdateConfirmOpen, setBatchUpdateConfirmOpen] = useState(false);
  const [batchUpdateRunning, setBatchUpdateRunning] = useState(false);
  const [batchUpdateProgress, setBatchUpdateProgress] = useState({ completed: 0, total: 0, name: "" });
  const [batchUpdateResult, setBatchUpdateResult] = useState<PluginUpdateBatchResult | null>(null);
  const batchUpdateRunningRef = useRef(false);
  const [installingOfficialId, setInstallingOfficialId] = useState<string | null>(null);
  const [officialConfirmId, setOfficialConfirmId] = useState<string | null>(null);
  const [updateConfirmId, setUpdateConfirmId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [extBridgeState, setExtBridgeState] = useState<ExtBridgeState | null>(pluginSettingsCache.extBridge);
  const [extBridgeSettled, setExtBridgeSettled] = useState<boolean>(() => pluginSettingsCache.extBridge !== null);
  const [spotlightDismissed, setSpotlightDismissed] = useState<boolean>(() => isBrowserExtSpotlightDismissed());
  const [extBridgeSetupPluginId, setExtBridgeSetupPluginId] = useState<string | null>(null);
  const [extBridgeSetupOrigin, setExtBridgeSetupOrigin] = useState<"install" | "toggle" | "detail">("toggle");
  const [extBridgeSetupLoading, setExtBridgeSetupLoading] = useState(false);
  const [extBridgeSetupBusy, setExtBridgeSetupBusy] = useState(false);
  const [extBridgeSetupError, setExtBridgeSetupError] = useState<string | null>(null);
  const [extBridgeSyncMode, setExtBridgeSyncMode] = useState<"all" | "selected">("all");
  const [extBridgeSelectedIds, setExtBridgeSelectedIds] = useState<string[]>([]);
  const [extBridgeHideOfficial, setExtBridgeHideOfficial] = useState(false);
  const [extBridgeQuickModelId, setExtBridgeQuickModelId] = useState("");
  const extBridgeSetupDirtyRef = useRef(false);
  const extBridgeSetupOpenIdRef = useRef<string | null>(null);
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(PENDING_PLUGIN_FOCUS_KEY);
    } catch {
      return null;
    }
  });

  const showToast = (message: string, actionOptions?: { label: string; onClick: () => void }) => {
    setFlash(
      actionOptions
        ? { message, actionLabel: actionOptions.label, onAction: actionOptions.onClick }
        : { message },
    );
  };

  useEffect(() => {
    if (plugins.data) pluginSettingsCache.list = plugins.data;
  }, [plugins.data]);

  useEffect(() => {
    if (updates.data) pluginSettingsCache.updates = updates.data;
  }, [updates.data]);

  useEffect(() => {
    if (!host) return;
    let alive = true;
    void readAddonFeatures(host)
      .then(next => {
        if (!alive) return;
        pluginSettingsCache.features = next;
        setAddonFeatures(next);
      })
      .catch(() => {});
    const unsub = host.subscribe<Partial<AddonFeatures>>("features", next => {
      if (!alive || !next || typeof next !== "object") return;
      if (typeof next.multiSession === "boolean") {
        setAddonFeatures(current => {
          const updated: AddonFeatures = {
            ...(current ?? { planner: false, multiSession: false }),
            multiSession: next.multiSession!,
          };
          pluginSettingsCache.features = updated;
          return updated;
        });
      }
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [host]);

  const localOpBusy = action.busy || syncing || featureBusy || Boolean(updatingPluginId) || batchUpdateRunning || Boolean(installingOfficialId) || quickBusyIds.length > 0 || extBridgeSetupBusy;
  const localOpBusyRef = useRef(false);
  localOpBusyRef.current = localOpBusy;
  const reloadPluginsRef = useRef(plugins.reload);
  reloadPluginsRef.current = plugins.reload;
  const reloadUpdatesRef = useRef(updates.reload);
  reloadUpdatesRef.current = updates.reload;
  const refreshCtrlRef = useRef<ReturnType<typeof createDeferredPluginRefreshController> | null>(null);
  if (!refreshCtrlRef.current) {
    refreshCtrlRef.current = createDeferredPluginRefreshController({
      isBusy: () => localOpBusyRef.current || quickBusyRef.current.size > 0,
      reloadPlugins: () => reloadPluginsRef.current(),
      reloadUpdates: () => reloadUpdatesRef.current(),
    });
  }

  useEffect(() => {
    const refreshCtrl = refreshCtrlRef.current!;
    const unsubHost = host?.subscribe("plugins", () => refreshCtrl.notify(true));
    const unsubBridge = pluginHostBridge()?.subscribe?.(() => refreshCtrl.notify(false));
    return () => {
      unsubHost?.();
      unsubBridge?.();
    };
  }, [host]);

  useEffect(() => {
    refreshCtrlRef.current?.flushIfIdle();
  }, [localOpBusy, quickBusyIds.length]);

  const isQuickBusy = (id: string) => quickBusyIds.includes(id);
  const markQuickBusy = (id: string) => {
    quickBusyRef.current.add(id);
    setQuickBusyIds(prev => (prev.includes(id) ? prev : [...prev, id]));
  };
  const clearQuickBusy = (id: string) => {
    quickBusyRef.current.delete(id);
    setQuickBusyIds(prev => prev.filter(item => item !== id));
    refreshCtrlRef.current?.flushIfIdle();
  };

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), flash.actionLabel ? 5200 : 3600);
    return () => clearTimeout(timer);
  }, [flash]);

  const effectivePluginsData: PluginList | null = plugins.data ?? pluginSettingsCache.list;
  const effectiveUpdates: PluginUpdateStatus | null = updateSnapshot ?? updates.data ?? pluginSettingsCache.updates;
  const updateItems = effectiveUpdates?.items ?? {};
  const updateOperationsBusy = updatingPluginId !== null || batchUpdateRunning;

  const items = useMemo(
    () => effectivePluginsData?.items ?? [],
    [effectivePluginsData?.items],
  );
  const browserExtRecord = useMemo(
    () => items.find(item => item.state !== "UNINSTALLED" && isExtBridgePlugin(item)) ?? null,
    [items],
  );
  const hasBrowserExtInstalled = Boolean(browserExtRecord);
  const coldLoading = (!effectivePluginsData && !plugins.error) || (!effectiveUpdates && !updates.error);

  function applyExtBridgeState(next: ExtBridgeState | null) {
    pluginSettingsCache.extBridge = next;
    setExtBridgeState(next);
  }

  function dismissBrowserExtSpotlight() {
    markBrowserExtSpotlightDismissed();
    setSpotlightDismissed(true);
  }

  async function fetchExtBridgeStatus(): Promise<ExtBridgeState | null> {
    try {
      const next = host
        ? await host.request<ExtBridgeState>("extbridge.status")
        : await api.extbridge.status();
      if (next && typeof next === "object") {
        applyExtBridgeState(next);
        setExtBridgeSettled(true);
        return next;
      }
      setExtBridgeSettled(true);
      return null;
    } catch {
      setExtBridgeSettled(true);
      return null;
    }
  }

  useEffect(() => {
    if (!effectivePluginsData) return;
    if (!hasBrowserExtInstalled) {
      applyExtBridgeState(null);
      setExtBridgeSettled(true);
      return;
    }
    let alive = true;
    if (pluginSettingsCache.extBridge === null) {
      setExtBridgeSettled(false);
    }
    const load = () => {
      const req = host
        ? host.request<ExtBridgeState>("extbridge.status")
        : api.extbridge.status();
      void req
        .then(next => {
          if (!alive) return;
          if (next && typeof next === "object") applyExtBridgeState(next);
          setExtBridgeSettled(true);
        })
        .catch(() => {
          if (alive) setExtBridgeSettled(true);
        });
    };
    load();
    const unsub = host?.subscribe("extbridge", () => {
      if (alive) load();
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [Boolean(effectivePluginsData), hasBrowserExtInstalled, host]);

  useEffect(() => {
    const onFocusPlugin = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (typeof id === "string" && id.trim()) {
        setPendingFocusId(id.trim());
      }
    };
    const onTabReselect = () => {
      setSelected(prev => {
        if (prev) returnToRef.current = prev;
        return null;
      });
      setConfirmForce(false);
      setConfirmUninstall(false);
      setUpdateConfirmId(null);
      setModalError(null);
    };
    const onFeatureNoticeSeen = () => {
      setSpotlightDismissed(true);
    };
    window.addEventListener("ekd:focus-plugin", onFocusPlugin);
    window.addEventListener("ekd:plugins-tab-reselect", onTabReselect);
    window.addEventListener("ekd:feature-notice-seen", onFeatureNoticeSeen);
    return () => {
      window.removeEventListener("ekd:focus-plugin", onFocusPlugin);
      window.removeEventListener("ekd:plugins-tab-reselect", onTabReselect);
      window.removeEventListener("ekd:feature-notice-seen", onFeatureNoticeSeen);
    };
  }, []);

  async function openExtBridgeSetupModal(pluginId: string, origin: "install" | "toggle" | "detail") {
    extBridgeSetupDirtyRef.current = false;
    extBridgeSetupOpenIdRef.current = pluginId;
    setExtBridgeSetupPluginId(pluginId);
    setExtBridgeSetupOrigin(origin);
    setExtBridgeSetupError(null);
    setExtBridgeSetupLoading(true);
    const seedFromState = (st: ExtBridgeState) => {
      const models = Array.isArray(st.models) ? st.models : [];
      const availableSet = new Set(models.map(m => m.id));
      const mode = st.modelSyncMode === "selected" ? "selected" : "all";
      const hasSavedSelection = Array.isArray(st.selectedModelIds);
      const savedSelected = hasSavedSelection
        ? st.selectedModelIds!.filter(id => availableSet.has(id))
        : [];
      setExtBridgeSyncMode(mode);
      setExtBridgeSelectedIds(
        mode === "selected" && hasSavedSelection
          ? savedSelected
          : (savedSelected.length > 0 ? savedSelected : models.map(m => m.id)),
      );
      setExtBridgeHideOfficial(Boolean(st.hideOfficialModels));
      setExtBridgeQuickModelId(
        st.overrideQuickActions || st.overrideOfficial ? (st.targetModelId || "") : "",
      );
    };
    if (extBridgeState) seedFromState(extBridgeState);
    try {
      const fresh = await fetchExtBridgeStatus();
      if (fresh && extBridgeSetupOpenIdRef.current === pluginId && !extBridgeSetupDirtyRef.current) {
        seedFromState(fresh);
      }
    } finally {
      if (extBridgeSetupOpenIdRef.current === pluginId) {
        setExtBridgeSetupLoading(false);
      }
    }
  }

  function closeExtBridgeSetupModal() {
    if (extBridgeSetupBusy) return;
    const origin = extBridgeSetupOrigin;
    extBridgeSetupOpenIdRef.current = null;
    extBridgeSetupDirtyRef.current = false;
    setExtBridgeSetupPluginId(null);
    setExtBridgeSetupError(null);
    dismissBrowserExtSpotlight();
    if (origin === "install") {
      showToast("已安装「浏览器扩展桥接」，拨动开关即可配置并开启接入。");
    }
  }

  async function confirmExtBridgeSetup() {
    if (!extBridgeSetupPluginId || extBridgeSetupBusy) return;
    const pluginId = extBridgeSetupPluginId;
    const models = Array.isArray(extBridgeState?.models) ? extBridgeState.models : [];
    const availableSet = new Set(models.map(m => m.id));
    const cleanSelected = extBridgeSelectedIds.filter(id => availableSet.has(id));
    if (extBridgeSyncMode === "selected" && models.length > 0 && cleanSelected.length === 0) {
      setExtBridgeSetupError("请至少勾选 1 个要导入的模型，或选择「同步全部 Kimi Code 模型」。");
      return;
    }
    setExtBridgeSetupBusy(true);
    setExtBridgeSetupError(null);
    setQuickError(null);
    const targetPlugin = items.find(item => item.id === pluginId);
    const needsEnable = !targetPlugin?.enabled;
    let enabledDuringSetup = false;
    try {
      if (needsEnable) {
        const enabledRecord = await api.plugins.enable(pluginId);
        if (enabledRecord.state === "BLOCKED") {
          setExtBridgeSetupPluginId(null);
          showToast("「浏览器扩展桥接」被门禁拦截，已打开详情页查看原因。");
          openDetail(pluginId);
          return;
        }
        enabledDuringSetup = true;
        await syncPluginHost();
      }
      const handover = Boolean(extBridgeState?.runtime?.systemProxy?.siblingOwner);
      const payload: Record<string, unknown> = {
        enabled: true,
        injectModels: true,
        hideOfficialModels: extBridgeHideOfficial,
        modelSyncMode: extBridgeSyncMode,
        selectedModelIds: extBridgeSyncMode === "selected" ? cleanSelected : [],
        targetModelId: extBridgeQuickModelId,
        overrideQuickActions: Boolean(extBridgeQuickModelId),
        overrideOfficial: Boolean(extBridgeQuickModelId && extBridgeState?.overrideOfficial),
        autoSystemProxy: true,
        allowHandover: handover,
      };
      const res = host
        ? await host.request<ExtBridgeActionResponse>("extbridge.takeover", payload)
        : await api.extbridge.takeover(payload);
      if (res?.state) {
        applyExtBridgeState(res.state);
        setExtBridgeSettled(true);
      }
      dismissBrowserExtSpotlight();
      extBridgeSetupOpenIdRef.current = null;
      extBridgeSetupDirtyRef.current = false;
      setExtBridgeSetupPluginId(null);
      plugins.reload();
      const warning = typeof res?.takeover?.warning === "string" ? res.takeover.warning : "";
      if (warning) {
        showToast(formatExtBridgeSetupError(warning), { label: "查看详情", onClick: () => openDetail(pluginId) });
      } else if (!res?.state?.runtime?.modelsSyncedAt) {
        showToast(
          "浏览器扩展桥接已开启。若开启前刚打开过扩展，旧缓存到期后会自动同步，之后每次改动 5 秒内生效。",
          { label: "查看详情", onClick: () => openDetail(pluginId) },
        );
      } else {
        showToast(
          "浏览器扩展桥接已开启生效，可在 Chrome / Edge 的 Kimi 扩展侧边栏选用 kcp/ 模型。",
          { label: "查看详情", onClick: () => openDetail(pluginId) },
        );
      }
    } catch (cause) {
      if (enabledDuringSetup) {
        await api.plugins.disable(pluginId).catch(() => {});
        await syncPluginHost().catch(() => {});
        plugins.reload();
      }
      void fetchExtBridgeStatus();
      setExtBridgeSetupError(formatExtBridgeSetupError(cause));
    } finally {
      setExtBridgeSetupBusy(false);
    }
  }
  const current = useMemo(() => items.find(item => item.id === selected) ?? null, [items, selected]);
  const detailActive = Boolean(current);
  const previewPrivileged = preview?.privilegedCapabilities ?? [];
  const needsPrivilegeConfirmation = granted.some(name => previewPrivileged.includes(name));

  useEffect(() => {
    onDetailChange?.(detailActive);
  }, [detailActive, onDetailChange]);

  useEffect(() => {
    if (detailActive) {
      let currentNode: Node | null = backRef.current;
      while (currentNode) {
        if (currentNode instanceof HTMLElement) {
          if (currentNode.scrollTop > 0) {
            currentNode.scrollTop = 0;
          }
          if (
            currentNode.classList.contains("settings-dialog") ||
            currentNode.classList.contains("ui-dialog") ||
            currentNode.getAttribute("role") === "dialog"
          ) break;
        }
        if (currentNode.parentElement) {
          currentNode = currentNode.parentElement;
        } else {
          const root = currentNode.getRootNode?.();
          currentNode = root && "host" in root ? (root as ShadowRoot).host : null;
        }
      }
      backRef.current?.focus({ preventScroll: true });
    } else if (returnToRef.current) {
      const target = rowRefs.current.get(returnToRef.current);
      target?.scrollIntoView?.({ block: "nearest" });
      target?.focus();
      returnToRef.current = null;
    }
  }, [detailActive]);

  function openDetail(id: string) {
    returnToRef.current = id;
    setConfirmForce(false);
    setConfirmUninstall(false);
    setUpdateConfirmId(null);
    setModalError(null);
    setSelected(id);
  }

  function closeDetail() {
    if (selected) returnToRef.current = selected;
    setConfirmForce(false);
    setConfirmUninstall(false);
    setUpdateConfirmId(null);
    setModalError(null);
    setSelected(null);
  }

  async function checkUpdates() {
    if (checkingUpdates || updatingPluginId !== null || batchUpdateRunning || installingOfficialId !== null) return;
    setCheckingUpdates(true);
    setUpdateCheckError(null);
    setQuickError(null);
    try {
      const status = await api.plugins.checkUpdates();
      pluginSettingsCache.updates = status;
      setUpdateSnapshot(status);
      const visibleAvailable = Object.values(status.items ?? {}).filter(
        item => item.updateAvailable,
      ).length;
      const installableCount = Object.values(status.items ?? {}).filter(
        item => item.installed === false && item.installAvailable,
      ).length;
      if (visibleAvailable > 0) {
        showToast(`发现 ${visibleAvailable} 个官方扩展可在线更新。`);
      } else if (installableCount > 0) {
        showToast(`官方扩展目录已更新，共 ${installableCount} 项可按需安装。`);
      } else {
        showToast("当前官方扩展均已是最新版本。");
      }
    } catch (error) {
      setUpdateCheckError(errorMessage(error) || "无法检查扩展更新，请稍后重试。");
    } finally {
      setCheckingUpdates(false);
    }
  }

  async function toggleMultiSession(next: boolean) {
    if (!host || featureBusy) return;
    setFeatureBusy(true);
    setQuickError(null);
    setModalError(null);
    try {
      const base = addonFeatures ?? (await readAddonFeatures(host).catch(() => ({ planner: false, multiSession: false })));
      const saved = await writeAddonFeatures(host, { ...base, multiSession: next });
      pluginSettingsCache.features = saved;
      setAddonFeatures(saved);
      setFeatureConfirmOpen(false);
      const meta = resolveExtensionMeta(MULTI_SESSION_FEATURE_ID);
      showToast(
        next
          ? `已开启「${meta.displayName}」，可在 ${meta.entryHint} 使用`
          : `已关闭「${meta.displayName}」。`,
      );
    } catch (error) {
      const msg = errorMessage(error) || "切换会话并排失败，请稍后重试。";
      if (featureConfirmOpen) setModalError(msg);
      else setQuickError(msg);
    } finally {
      setFeatureBusy(false);
    }
  }

  async function applyOfficialInstall(item: PluginUpdateItem) {
    if (
      installingOfficialId !== null
      || updatingPluginId !== null
      || batchUpdateRunning
      || checkingUpdates
      || action.busy
      || syncing
    ) return;
    setInstallingOfficialId(item.pluginId);
    setQuickError(null);
    setUpdateCheckError(null);
    setModalError(null);
    action.clearError();
    try {
      let targetItem = item;
      if (!targetItem.installAvailable) {
        let freshStatus = await api.plugins.updates().catch(() => null);
        if (!freshStatus?.items?.[item.pluginId]?.installAvailable) {
          freshStatus = await api.plugins.checkUpdates();
        }
        if (freshStatus) {
          pluginSettingsCache.updates = freshStatus;
          setUpdateSnapshot(freshStatus);
          targetItem = freshStatus.items?.[item.pluginId] ?? targetItem;
        }
      }
      if (!targetItem.installAvailable || !targetItem.canApply) {
        setModalError(targetItem.cannotApplyReason || "无法获取已签名的官方扩展包，请检查网络后重试。");
        return;
      }
      let installed = await api.plugins.installOfficial(targetItem.pluginId, {
        expectedVersion: targetItem.latestVersion,
        confirmCapabilities: true,
        confirmPrivileged: true,
      });
      if (installed.id === BROWSER_EXT_PLUGIN_ID) {
        dismissBrowserExtSpotlight();
        setOfficialConfirmId(null);
        setModalError(null);
        plugins.reload();
        const refreshed = await api.plugins.updates().catch(() => null);
        if (refreshed) {
          pluginSettingsCache.updates = refreshed;
          setUpdateSnapshot(refreshed);
        } else {
          updates.reload();
        }
        void openExtBridgeSetupModal(installed.id, "install");
        return;
      }
      let migrationNeeded = false;
      if (!installed.enabled && installed.state === "DISABLED" && installed.compatible !== false) {
        try {
          installed = await api.plugins.enable(installed.id);
        } catch (enableErr) {
          if (isMigrationGate(enableErr)) {
            migrationNeeded = true;
          } else {
            throw enableErr;
          }
        }
      }
      const syncMessage = await syncPluginHost();
      setOfficialConfirmId(null);
      setModalError(null);
      const meta = resolveExtensionMeta(installed.id, {
        name: installed.name,
        description: installed.description,
        category: installed.category ?? targetItem.category,
        entryHint: installed.entryHint ?? targetItem.entryHint,
      });
      if (migrationNeeded || installed.state === "BLOCKED") {
        showToast(
          `已安装「${meta.displayName}」，完成迁移确认后即可启用。`,
          { label: "查看详情", onClick: () => openDetail(installed.id) },
        );
      } else if (syncMessage) {
        setQuickError(`已安装「${meta.displayName}」，但界面同步失败：${syncMessage}`);
      } else {
        showToast(
          `已安装「${meta.displayName}」，可在 ${meta.entryHint} 使用`,
          installed.hasSettings
            ? { label: "打开设置", onClick: () => openDetail(installed.id) }
            : undefined,
        );
      }
      plugins.reload();
      const refreshed = await api.plugins.updates().catch(() => null);
      if (refreshed) {
        pluginSettingsCache.updates = refreshed;
        setUpdateSnapshot(refreshed);
      } else {
        updates.reload();
      }
      if (installed.enabled) {
        await maybePromptSchedulerAutoAttach(installed);
      }
    } catch (error) {
      const message = errorMessage(error) || "官方扩展安装失败，请稍后重试。";
      setModalError(message);
    } finally {
      setInstallingOfficialId(null);
    }
  }

  async function applyPluginUpdate(plugin: PluginRecord, update: PluginUpdateItem) {
    if (updatingPluginId !== null || checkingUpdates || batchUpdateRunningRef.current || quickBusyRef.current.has(plugin.id) || (detailActive && selected === plugin.id && action.busy)) return;
    setUpdatingPluginId(plugin.id);
    setQuickError(null);
    setUpdateCheckError(null);
    setModalError(null);
    action.clearError();
    try {
      const updated = await updateOfficialPlugin(plugin, update);
      setUpdateConfirmId(null);
      setModalError(null);
      const meta = resolveExtensionMeta(updated.id, updated);
      showToast(`已将「${meta.displayName}」热更新到 v${updated.version}，无需重启 Kimi Code。`);
      await refreshPluginUpdates();
      if (selected === plugin.id) activity.reload();
    } catch (error) {
      const message = errorMessage(error) || "扩展更新失败，已保持原版本。";
      setModalError(message);
      if (selected === plugin.id) setUpdateCheckError(message);
      else setQuickError(message);
    } finally {
      setUpdatingPluginId(null);
    }
  }

  async function updateOfficialPlugin(plugin: PluginRecord, update: PluginUpdateItem): Promise<PluginRecord> {
    const updated = await api.plugins.update(plugin.id, {
      expectedVersion: update.latestVersion,
      confirmCapabilities: true,
      confirmPrivileged: true,
    });
    const syncMessage = await syncPluginHost();
    if (syncMessage) throw new Error(`已更新到 v${updated.version}，但界面同步失败：${syncMessage}`);
    await plugins.reload();
    return updated;
  }

  async function refreshPluginUpdates() {
    plugins.reload();
    const refreshed = await api.plugins.updates().catch(() => null);
    if (refreshed) {
      pluginSettingsCache.updates = refreshed;
      setUpdateSnapshot(refreshed);
    } else {
      updates.reload();
    }
  }

  async function updateAllPlugins(targets: ReturnType<typeof collectPluginUpdateTargets>) {
    if (batchUpdateRunningRef.current || targets.length === 0) return;
    batchUpdateRunningRef.current = true;
    setBatchUpdateRunning(true);
    setBatchUpdateResult(null);
    setQuickError(null);
    setUpdateCheckError(null);
    setModalError(null);
    action.clearError();
    try {
      const result = await updatePluginsSequentially(targets, async ({ plugin, update }) => {
        setUpdatingPluginId(plugin.id);
        try {
          await updateOfficialPlugin(plugin, update);
        } finally {
          setUpdatingPluginId(null);
        }
      }, (completed, total, target) => {
        setBatchUpdateProgress({ completed, total, name: target ? resolveExtensionMeta(target.plugin.id, target.plugin).displayName : "" });
      });
      setBatchUpdateResult(result);
      setBatchUpdateConfirmOpen(false);
      await refreshPluginUpdates();
      if (result.failed.length === 0) {
        showToast(`已完成 ${result.succeeded.length} 个官方扩展更新，无需重启 Kimi Code。`);
      } else if (result.succeeded.length > 0) {
        showToast(`已更新 ${result.succeeded.length} 个，${result.failed.length} 个失败；失败原因见下方。`);
      }
    } finally {
      batchUpdateRunningRef.current = false;
      setBatchUpdateRunning(false);
      setUpdatingPluginId(null);
    }
  }
  const activity = useResource<PluginActivity[]>(
    `plugins/activity/${selected ?? ""}`,
    async () => (selected ? (await api.plugins.activity(selected)).items : []),
    { enabled: Boolean(selected) },
  );

  // Must stay above all conditional early returns (detail subpage views) so
  // React hook order never changes when opening or closing a plugin detail page.
  useEffect(() => {
    if (!pendingFocusId || coldLoading) return;
    const targetId = pendingFocusId;
    const installed = items.find(item => item.id === targetId && item.state !== "UNINSTALLED");
    if (installed && isExtBridgePlugin(installed) && installed.enabled && !extBridgeSettled) {
      return;
    }
    setPendingFocusId(null);
    try {
      if (window.sessionStorage.getItem(PENDING_PLUGIN_FOCUS_KEY) === targetId) {
        window.sessionStorage.removeItem(PENDING_PLUGIN_FOCUS_KEY);
      }
    } catch {
      // ignore
    }
    setStatusFilter("all");
    setCategoryFilter("all");
    if (installed) {
      if (isExtBridgePlugin(installed) && (!installed.enabled || !isExtBridgeReady(extBridgeState))) {
        void openExtBridgeSetupModal(installed.id, "toggle");
      } else {
        openDetail(installed.id);
      }
      return;
    }
    if (updateItems[targetId]) {
      setSelected(null);
      setModalError(null);
      setOfficialConfirmId(targetId);
    }
  }, [pendingFocusId, coldLoading, items, updateItems, extBridgeState, extBridgeSettled]);

  async function syncHost() {
    syncCountRef.current += 1;
    setSyncing(true);
    setSyncError(null);
    try {
      setSyncError(await syncPluginHost());
    } finally {
      syncCountRef.current = Math.max(0, syncCountRef.current - 1);
      if (syncCountRef.current === 0) setSyncing(false);
    }
  }

  async function maybePromptSchedulerAutoAttach(record: PluginRecord) {
    const isScheduler = record.id === SCHEDULER_PLUGIN_ID
      || (record.capabilities ?? []).includes("schedule:manage");
    if (!isScheduler || !host) return;
    try {
      const status = await host.request<{
        host?: { dailyInstance?: boolean };
        agent?: { enabled?: boolean };
        platform?: string;
        autoAttachKind?: string;
        available?: boolean;
        unavailableReason?: string;
      }>("attach.status");
      if (status?.agent?.enabled) {
        setAutoAttachPrompt(null);
        return;
      }
      setAutoAttachConsent(false);
      setAutoAttachError(null);
      setAutoAttachPrompt({
        pluginName: record.name || record.id,
        platform: status?.platform ?? "",
        autoAttachKind: status?.autoAttachKind ?? "",
        available: status?.available !== false,
        unavailableReason: status?.unavailableReason ?? "",
        dailyInstance: status?.host?.dailyInstance === true,
      });
    } catch {
      // Do not block plugin activation if attach.status is temporarily unavailable.
    }
  }

  async function enableAutoAttachFromPrompt() {
    if (!host || !autoAttachPrompt) return;
    setAutoAttachBusy(true);
    setAutoAttachError(null);
    try {
      await host.request("attach.enable", { allowDailyInstance: autoAttachConsent });
      setAutoAttachPrompt(null);
      showToast("已开启「随 Kimi Code 自动接入」。Kimi Code 重启后定时任务将自动恢复接入并按时运行。");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ekd:attach-changed"));
      }
    } catch (error) {
      setAutoAttachError(errorMessage(error) || "开启自动接入失败，请稍后在「状态与诊断」中重试。");
    } finally {
      setAutoAttachBusy(false);
    }
  }

  async function afterStateChange(record: PluginRecord) {
    await syncHost();
    const meta = resolveExtensionMeta(record.id, record);
    showToast(`「${meta.displayName}」现在${PLAIN_STATE[record.state] ?? stateLabel(record.state)}。`);
    plugins.reload();
    activity.reload();
  }

  async function run(id: string, kind: "enable" | "disable" | "uninstall", options?: { deleteData?: boolean }) {
    if (batchUpdateRunningRef.current) return;
    if (kind === "uninstall") {
      const done = await action.run(() => api.plugins.uninstall(id, options));
      if (done) {
        if (id === BROWSER_EXT_PLUGIN_ID) {
          dismissBrowserExtSpotlight();
        }
        await syncHost();
        setConfirmUninstall(false);
        setSelected(null);
        showToast(
          options?.deleteData
            ? "增强插件及其本地数据已卸载并删除。"
            : "增强插件已卸载，相关任务数据已保留。",
        );
        plugins.reload();
        const refreshed = await api.plugins.updates().catch(() => null);
        if (refreshed) {
          pluginSettingsCache.updates = refreshed;
          setUpdateSnapshot(refreshed);
        } else {
          updates.reload();
        }
      }
      return;
    }
    if (kind === "enable") {
      const target = items.find(item => item.id === id);
      if (target && isExtBridgePlugin(target)) {
        void openExtBridgeSetupModal(id, "detail");
        return;
      }
    }
    const result = await action.run(() => (kind === "enable" ? api.plugins.enable(id) : api.plugins.disable(id)));
    if (result && "state" in result) {
      markQuickBusy(id);
      try {
        await afterStateChange(result);
      } finally {
        clearQuickBusy(id);
      }
      if (kind === "enable") {
        await maybePromptSchedulerAutoAttach(result);
      } else {
        if (id === SCHEDULER_PLUGIN_ID) {
          setAutoAttachPrompt(null);
        }
        if (isExtBridgePlugin(result)) {
          dismissBrowserExtSpotlight();
          void fetchExtBridgeStatus();
        }
      }
    }
  }

  /* The list row cannot host a migration panel, so a gated enable lands the user
     on the detail page that owns the confirmation. */
  async function quickToggle(plugin: PluginRecord, next: boolean) {
    if (batchUpdateRunningRef.current || !canStartQuickToggle({ pluginId: plugin.id, quickBusyIds: quickBusyRef.current, updatingPluginId })) return;
    if (next && isExtBridgePlugin(plugin)) {
      setQuickError(null);
      void openExtBridgeSetupModal(plugin.id, "toggle");
      return;
    }
    setQuickError(null);
    markQuickBusy(plugin.id);
    try {
      const record = next ? await api.plugins.enable(plugin.id) : await api.plugins.disable(plugin.id);
      await afterStateChange(record);
      if (next && record.state === "BLOCKED") {
        const meta = resolveExtensionMeta(record.id, record);
        showToast(`「${meta.displayName}」被门禁拦截，已打开详情页查看原因。`);
        openDetail(plugin.id);
        return;
      }
      if (next) {
        await maybePromptSchedulerAutoAttach(record);
      } else {
        if (plugin.id === SCHEDULER_PLUGIN_ID) {
          setAutoAttachPrompt(null);
        }
        if (isExtBridgePlugin(plugin)) {
          dismissBrowserExtSpotlight();
          void fetchExtBridgeStatus();
        }
      }
    } catch (error) {
      if (isMigrationGate(error)) {
        const meta = resolveExtensionMeta(plugin.id, plugin);
        showToast(`「${meta.displayName}」需要先完成独立版迁移，已打开详情页。`);
        openDetail(plugin.id);
        plugins.reload();
      } else {
        setQuickError(errorMessage(error));
      }
    } finally {
      clearQuickBusy(plugin.id);
    }
  }

  function closeInstall() {
    setInstallOpen(false);
    setInstallPath("");
    setPreview(null);
    setGranted([]);
    setReconfirmGrants(false);
    setConfirmPrivileged(false);
    setInstallError(null);
    action.clearError();
  }

  async function pickInstallPath(kind: "directory" | "zip") {
    if (!host || pickerBusy || previewBusy) return;
    setPickerBusy(kind);
    setInstallError(null);
    try {
      let path: string | undefined;
      if (kind === "directory") {
        const picked = await host.request<{ path?: string }>("host.pickDirectory", { title: "选择增强插件文件夹" });
        path = picked?.path;
      } else {
        const files = await host.request<Array<{ path: string; name: string }>>("host.pickFiles", { title: "选择增强插件 .zip 包", filters: [{ name: "ZIP 插件包", extensions: ["zip"] }], single: true });
        path = (files?.find(file => /\.zip$/i.test(file.name || file.path)) ?? files?.[0])?.path;
      }
      if (path) setInstallPath(path);
    } catch (error) {
      setInstallError(errorMessage(error) || "无法打开文件选择器，请手动输入路径。");
    } finally {
      setPickerBusy(null);
    }
  }

  // Validation is a separate, side-effect-free step: the user sees the manifest
  // and the capability list before anything is written to disk, and the install
  // carries exactly the list they confirmed.
  async function inspect() {
    if (previewBusy || pickerBusy) return;
    action.clearError();
    setConfirmPrivileged(false);
    setInstallError(null);
    setPreview(null);
    setGranted([]);
    if (!installPath.trim()) {
      setInstallError("请填写增强插件文件夹或 zip 的完整路径。");
      return;
    }
    setPreviewBusy(true);
    try {
      const result = await api.plugins.preview(installPath.trim());
      setPreview(result);
      setGranted(reconfirmGrants ? [] : result.capabilities);
    } catch (error) {
      setInstallError(errorMessage(error) || "无法读取这个增强插件包。");
    } finally {
      setPreviewBusy(false);
    }
  }

  async function install() {
    if (!preview || action.busy || (needsPrivilegeConfirmation && !confirmPrivileged)) return;
    setInstallError(null);
    const installed = await action.run(async () => {
      try {
        return await api.installPlugin(installPath.trim(), preview.packageDigest, granted, needsPrivilegeConfirmation ? true : undefined);
      } catch (error) {
        if (error instanceof ApiError && error.code === "PLUGIN_PACKAGE_CHANGED") {
          setPreview(null);
          setGranted([]);
          setConfirmPrivileged(false);
          setReconfirmGrants(true);
        }
        throw error;
      }
    });
    if (installed && "state" in installed) {
      await syncHost();
      closeInstall();
      openDetail(installed.id);
      showToast(`已安装「${installed.name}」。增强插件保持停用，可以从详情页启用。`);
      plugins.reload();
    }
  }

  async function forceEnable(id: string) {
    const result = await action.run(() => api.plugins.forceEnable(id));
    if (result && "state" in result) {
      await syncHost();
      setConfirmForce(false);
      showToast(`「${result.name || result.id}」已强制启用。它未在当前宿主版本验证。`);
      plugins.reload();
      activity.reload();
      await maybePromptSchedulerAutoAttach(result);
    }
  }

  async function restore(id: string) {
    const result = await action.run(() => api.plugins.restore(id));
    if (result && "state" in result) {
      await syncHost();
      const meta = resolveExtensionMeta(result.id, result);
      showToast(`官方扩展「${meta.displayName}」已恢复，保持停用。`);
      plugins.reload();
      activity.reload();
    }
  }

  const safeMode = Boolean(effectivePluginsData?.safeMode);
  const syncNotice = syncError ? (
    <div className="inline-actions">
      <ErrorNotice
        title="侧栏尚未同步"
        message={syncError}
        recovery="核心已保存这次变更。重试只刷新增强插件界面，不会重复写入。"
      />
      <ActionButton icon="refresh" onClick={() => void syncHost()} busy={syncing}>
        重新同步侧栏
      </ActionButton>
    </div>
  ) : null;

  const toastBanner = flash ? (
    <div className="save-flash plugin-toast" role="status" data-ekd-plugin-toast="true">
      <span className="plugin-toast-copy">
        <Icon name="check" size={15} />
        <span>{flash.message}</span>
      </span>
      {flash.actionLabel && flash.onAction ? (
        <button type="button" className="plugin-toast-link" onClick={flash.onAction}>
          {flash.actionLabel}
        </button>
      ) : null}
    </div>
  ) : null;

  const autoAttachDialog = autoAttachPrompt ? (
    <PluginModal
      title="建议开启自动接入"
      subtitle="定时任务后台运行"
      icon="clock"
      busy={autoAttachBusy}
      onClose={() => setAutoAttachPrompt(null)}
      onConfirm={
        autoAttachPrompt.available && (!autoAttachPrompt.dailyInstance || autoAttachConsent)
          ? () => void enableAutoAttachFromPrompt()
          : undefined
      }
      dataAttr={{ "data-ekd-autoattach-prompt": "true" }}
    >
      <p className="plugin-modal-desc">
        已启用「{autoAttachPrompt.pluginName}」，但当前未开启
        {autoAttachPrompt.autoAttachKind === "windows_launcher" || autoAttachPrompt.platform === "windows"
          ? " Windows 登录后自动接入"
          : " macOS 登录后自动接入"}
        。如果不开启，Kimi Code 重启后，定时任务要等您手动重新接入才会运行。
      </p>
      {autoAttachPrompt.dailyInstance ? (
        <label className="capability-choice">
          <input
            type="checkbox"
            checked={autoAttachConsent}
            onChange={event => setAutoAttachConsent(event.target.checked)}
          />
          <span>我知道开启后会接入当前日常 Kimi Code 客户端界面</span>
        </label>
      ) : null}
      {!autoAttachPrompt.available && autoAttachPrompt.unavailableReason ? (
        <p className="plugin-modal-trust">{autoAttachPrompt.unavailableReason}</p>
      ) : null}
      {autoAttachError ? (
        <ErrorNotice message={autoAttachError} onDismiss={() => setAutoAttachError(null)} />
      ) : null}
      <div className="plugin-modal-actions">
        <ActionButton variant="quiet" onClick={() => setAutoAttachPrompt(null)} disabled={autoAttachBusy}>
          暂不开启
        </ActionButton>
        {autoAttachPrompt.available ? (
          <ActionButton
            variant="primary"
            icon="check"
            onClick={() => void enableAutoAttachFromPrompt()}
            busy={autoAttachBusy}
            disabled={autoAttachPrompt.dailyInstance && !autoAttachConsent}
          >
            立即开启
          </ActionButton>
        ) : null}
      </div>
    </PluginModal>
  ) : null;

  const updateConfirmTarget = updateConfirmId
    ? (() => {
        const plugin = items.find(item => item.id === updateConfirmId) ?? null;
        const update = updateItems[updateConfirmId] ?? null;
        return plugin && update && update.updateAvailable ? { plugin, update } : null;
      })()
    : null;

  const updateConfirmModal = updateConfirmTarget ? (() => {
    const { plugin, update } = updateConfirmTarget;
    const meta = resolveExtensionMeta(plugin.id, {
      name: plugin.name,
      description: plugin.description,
      category: plugin.category ?? update.category,
      entryHint: plugin.entryHint ?? update.entryHint,
    });
    const busy = updatingPluginId === plugin.id;
    const notes = update.releaseNotes?.trim() || "";
    return (
      <PluginModal
        title={`更新「${meta.displayName}」`}
        subtitle={`v${plugin.version} → v${update.latestVersion}`}
        icon={meta.icon}
        busy={busy}
        onClose={() => {
          setUpdateConfirmId(null);
          setModalError(null);
        }}
        onConfirm={update.canApply ? () => void applyPluginUpdate(plugin, update) : undefined}
        confirmDisabled={!update.canApply || busy}
        dataAttr={{ "data-ekd-official-update-modal": plugin.id }}
      >
        {notes ? <p className="plugin-modal-notes">{notes}</p> : null}
        {!update.canApply && update.cannotApplyReason ? (
          <InfoNote tone="warn">
            <p>{update.cannotApplyReason}</p>
          </InfoNote>
        ) : null}
        {modalError ? <ErrorNotice message={modalError} onDismiss={() => setModalError(null)} /> : null}
        <p className="plugin-modal-trust">
          更新会保留现有配置与本地数据，热更新立即生效，无需重启 Kimi Code。
        </p>
        <div className="plugin-modal-actions">
          <ActionButton
            variant="quiet"
            onClick={() => {
              setUpdateConfirmId(null);
              setModalError(null);
            }}
            disabled={busy}
          >
            取消
          </ActionButton>
          <ActionButton
            variant="primary"
            icon="download"
            onClick={() => void applyPluginUpdate(plugin, update)}
            busy={busy}
            disabled={!update.canApply || busy}
          >
            {busy ? "更新中…" : "确认更新"}
          </ActionButton>
        </div>
      </PluginModal>
    );
  })() : null;

  const extBridgeSetupModal = extBridgeSetupPluginId ? (() => {
    const models = Array.isArray(extBridgeState?.models) ? extBridgeState.models : [];
    const availableSet = new Set(models.map(m => m.id));
    const selectedSet = new Set(extBridgeSelectedIds.filter(id => availableSet.has(id)));
    const sp = extBridgeState?.runtime?.systemProxy;
    const siblingName = sp?.siblingOwner?.appName || "KimiWork +";
    const hasSibling = Boolean(sp?.siblingOwner);
    const chainedProxy = sp?.chainedProxy || "";
    const confirmLabel = extBridgeSetupBusy
      ? "正在开启接入…"
      : (hasSibling ? "切回 KimiCode+ 并开启" : "确认并开启接入");

    return (
      <PluginModal
        title="配置并开启「浏览器扩展桥接」"
        subtitle="Chrome / Edge 官方 Kimi 扩展 · 零重复录 Key"
        icon="external"
        wide
        busy={extBridgeSetupBusy}
        onClose={closeExtBridgeSetupModal}
        onConfirm={() => void confirmExtBridgeSetup()}
        confirmDisabled={extBridgeSetupBusy || extBridgeSetupLoading || safeMode}
        dataAttr={{ "data-ekd-extbridge-setup-modal": extBridgeSetupPluginId }}
      >
        {extBridgeSetupLoading && !extBridgeState ? (
          <p className="plugin-modal-desc">正在读取当前 Kimi Code 模型列表与代理状态…</p>
        ) : (
          <>
            <div className="plugin-eb-section">
              <span className="plugin-eb-section-label">1. 模型导入方式</span>
              <div className="plugin-eb-radio-list" role="radiogroup" aria-label="模型导入方式">
                <label className={`plugin-eb-radio-card${extBridgeSyncMode === "all" ? " is-selected" : ""}`}>
                  <input
                    type="radio"
                    name="ekd-eb-sync-mode"
                    value="all"
                    checked={extBridgeSyncMode === "all"}
                    disabled={extBridgeSetupBusy}
                    onChange={() => {
                      extBridgeSetupDirtyRef.current = true;
                      setExtBridgeSyncMode("all");
                      setExtBridgeSetupError(null);
                    }}
                  />
                  <span className="plugin-eb-radio-copy">
                    <strong>同步全部 Kimi Code 模型（推荐）</strong>
                    <span>
                      直接复用 Kimi Code 当前已配置的全部模型（已发现 {models.length} 个），后续增删模型自动保持一致。
                    </span>
                  </span>
                </label>
                <label className={`plugin-eb-radio-card${extBridgeSyncMode === "selected" ? " is-selected" : ""}`}>
                  <input
                    type="radio"
                    name="ekd-eb-sync-mode"
                    value="selected"
                    checked={extBridgeSyncMode === "selected"}
                    disabled={extBridgeSetupBusy}
                    onChange={() => {
                      extBridgeSetupDirtyRef.current = true;
                      setExtBridgeSyncMode("selected");
                      setExtBridgeSetupError(null);
                      if (extBridgeSelectedIds.length === 0 && models.length > 0) {
                        setExtBridgeSelectedIds(models.map(m => m.id));
                      }
                    }}
                  />
                  <span className="plugin-eb-radio-copy">
                    <strong>仅导入选定模型</strong>
                    <span>只把下面勾选的模型加入浏览器扩展侧边栏下拉框，减少下拉列表长度。</span>
                  </span>
                </label>
              </div>
              {extBridgeSyncMode === "selected" ? (
                <div className="plugin-eb-picker" data-ekd-extbridge-model-picker="true">
                  <div className="plugin-eb-picker-bar">
                    <span>
                      {models.length > 0
                        ? `已勾选 ${selectedSet.size} / ${models.length} 个模型`
                        : "暂未读取到 Kimi Code 模型配置"}
                    </span>
                    {models.length > 0 ? (
                      <span className="plugin-eb-picker-tools">
                        <button
                          type="button"
                          className="plugin-card-link"
                          disabled={extBridgeSetupBusy || selectedSet.size === models.length}
                          onClick={() => {
                            extBridgeSetupDirtyRef.current = true;
                            setExtBridgeSelectedIds(models.map(m => m.id));
                            setExtBridgeSetupError(null);
                          }}
                        >
                          全选
                        </button>
                        <button
                          type="button"
                          className="plugin-card-link"
                          disabled={extBridgeSetupBusy || selectedSet.size === 0}
                          onClick={() => {
                            extBridgeSetupDirtyRef.current = true;
                            setExtBridgeSelectedIds([]);
                          }}
                        >
                          清空
                        </button>
                      </span>
                    ) : null}
                  </div>
                  {models.length > 0 ? (
                    <div className="plugin-eb-picker-grid">
                      {models.map(model => {
                        const clean = cleanExtModelDisplayName(model);
                        const checked = selectedSet.has(model.id);
                        return (
                          <label
                            key={model.id}
                            className="plugin-eb-picker-item"
                            title={model.providerLabel ? `${clean} · ${model.providerLabel}` : clean}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={extBridgeSetupBusy}
                              onChange={event => {
                                extBridgeSetupDirtyRef.current = true;
                                const next = new Set(selectedSet);
                                if (event.target.checked) next.add(model.id);
                                else next.delete(model.id);
                                setExtBridgeSelectedIds([...next]);
                                setExtBridgeSetupError(null);
                              }}
                            />
                            <span className="plugin-eb-picker-name">{clean}</span>
                            {model.providerLabel ? (
                              <span className="plugin-eb-picker-prov">{model.providerLabel}</span>
                            ) : null}
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              ) : null}
              <label className={`plugin-eb-check-card${extBridgeHideOfficial ? " is-selected" : ""}`}>
                <input
                  type="checkbox"
                  checked={extBridgeHideOfficial}
                  disabled={extBridgeSetupBusy}
                  onChange={event => {
                    extBridgeSetupDirtyRef.current = true;
                    setExtBridgeHideOfficial(event.target.checked);
                  }}
                />
                <span className="plugin-eb-radio-copy">
                  <strong>隐藏官方模型</strong>
                  <span>仅显示 Kimi Code 导入的模型；不勾选时官方模型排在前面，导入模型排在后面。</span>
                </span>
              </label>
            </div>

            <div className="plugin-eb-section">
              <label className="plugin-eb-section-label" htmlFor="ekd-eb-quick-model">
                2. 网页划词解释 / 翻译模型
              </label>
              <select
                id="ekd-eb-quick-model"
                className="plugin-eb-select"
                value={extBridgeQuickModelId}
                disabled={extBridgeSetupBusy}
                onChange={event => {
                  extBridgeSetupDirtyRef.current = true;
                  setExtBridgeQuickModelId(event.target.value);
                }}
              >
                <option value="">官方默认（不替换网页划词，侧边栏仍可自由选择 kcp/ 模型）</option>
                {models.map(model => {
                  const clean = cleanExtModelDisplayName(model);
                  const prov = model.providerLabel ? ` · ${model.providerLabel}` : "";
                  const proto = model.protocol && model.protocol !== "openai" ? ` [${model.protocol}]` : "";
                  const rec = model.id === extBridgeState?.recommendedModelId ? " · 推荐" : "";
                  return (
                    <option key={model.id} value={model.id}>
                      {`${clean}${prov}${proto}${rec}`}
                    </option>
                  );
                })}
              </select>
              <p className="plugin-eb-hint">
                网页划词悬浮条没有单独的模型下拉框：选「官方默认」保持官方划词，或在这里固定指定一个 Kimi Code 模型。
              </p>
            </div>

            {hasSibling ? (
              <InfoNote tone="warn">
                <p>
                  当前浏览器扩展分流正由 {siblingName} 负责；确认后会平滑切回 KimiCode+，原有系统代理设置会自动保留。
                </p>
              </InfoNote>
            ) : (
              <p className="plugin-modal-trust">
                确认后会自动信任仅限 agent-gw.kimi.com 的本机专用证书并配置系统分流
                {chainedProxy ? `（自动串联现有代理 ${chainedProxy}，不冲突）` : "（兼容无代理与 TUN 模式）"}
                ，关闭开关即自动还原。
              </p>
            )}
          </>
        )}
        {extBridgeSetupError ? (
          <ErrorNotice message={extBridgeSetupError} onDismiss={() => setExtBridgeSetupError(null)} />
        ) : null}
        <div className="plugin-modal-actions">
          <ActionButton variant="quiet" onClick={closeExtBridgeSetupModal} disabled={extBridgeSetupBusy}>
            {extBridgeSetupOrigin === "install" ? "稍后开启" : "取消"}
          </ActionButton>
          <ActionButton
            variant="primary"
            icon="check"
            onClick={() => void confirmExtBridgeSetup()}
            busy={extBridgeSetupBusy}
            disabled={extBridgeSetupBusy || extBridgeSetupLoading || safeMode}
          >
            {confirmLabel}
          </ActionButton>
        </div>
      </PluginModal>
    );
  })() : null;

  if (current && current.state === "UNINSTALLED") {
    const meta = resolveExtensionMeta(current.id, current);
    return (
      <div className="ekds-plugins ekds-subpage" data-ekd-plugin-detail={current.id}>
        <button type="button" className="ekds-back" ref={backRef} onClick={closeDetail}>
          <Icon name="arrowRight" size={14} />返回增强插件
        </button>
        <div className="plugins-detail-head">
          <div className="plugins-detail-title">
            <h2>{meta.displayName}</h2>
            <span className="num">{current.id} · v{current.version}</span>
          </div>
          <StateBadge state={current.state} tone={stateTone(current.state)} label={PLAIN_STATE[current.state] ?? stateLabel(current.state)} />
        </div>
        {toastBanner}
        {syncNotice}
        {action.error ? (
          <ErrorNotice message={errorMessage(action.error)} recovery={errorRecovery(action.error)} onDismiss={action.clearError} />
        ) : null}
        <Panel title="已卸载的官方扩展">
          <p className="panel-note">
            该扩展已被卸载。你可以恢复并重新启用，或返回目录重新安装最新版本。
          </p>
          <ActionButton icon="refresh" onClick={() => void restore(current.id)} busy={action.busy || syncing}>
            恢复官方扩展
          </ActionButton>
        </Panel>
        {extBridgeSetupModal}
      </div>
    );
  }

  if (current) {
    const capabilities = current.capabilities ?? [];
    const privileged = current.privilegedCapabilities ?? [];
    const ungranted = (current.declaredCapabilities ?? []).filter(name => !capabilities.includes(name));
    const hasScheduler = capabilities.includes("schedule:manage")
      || (current.declaredCapabilities ?? []).includes("schedule:manage");
    const currentUpdate = updateItems[current.id];
    const hasUpdate = Boolean(currentUpdate?.updateAvailable);
    const isUpdatingThis = updatingPluginId === current.id;
    const meta = resolveExtensionMeta(current.id, {
      name: current.name,
      description: current.description,
      category: current.category ?? currentUpdate?.category,
      entryHint: current.entryHint ?? currentUpdate?.entryHint,
    });
    return (
      <div className="ekds-plugins ekds-subpage" data-ekd-plugin-detail={current.id}>
        <button type="button" className="ekds-back" ref={backRef} onClick={closeDetail}>
          <Icon name="arrowRight" size={14} />返回增强插件
        </button>

        <div className="plugins-detail-head">
          <div className="plugins-detail-identity">
            <span className="plugin-glyph" aria-hidden="true">
              <Icon name={current.state === "CORRUPT" || current.state === "FAULTED" ? "alert" : meta.icon} size={18} />
            </span>
            <div className="plugins-detail-title">
              <div className="plugins-detail-title-row">
                <h2>{meta.displayName}</h2>
                <StateBadge state={current.state} tone={stateTone(current.state)} label={PLAIN_STATE[current.state] ?? stateLabel(current.state)} />
              </div>
              <span className="num">
                v{current.version} · {current.source === "BUNDLED" ? "官方签名" : "本地安装"} · {current.id}
              </span>
            </div>
          </div>
          <div className="plugins-detail-header-actions">
            {current.source === "BUNDLED" ? (
              <ActionButton
                icon="refresh"
                variant="quiet"
                onClick={() => void checkUpdates()}
                busy={checkingUpdates}
                disabled={updatingPluginId !== null || action.busy}
              >
                检查更新
              </ActionButton>
            ) : null}
            {current.enabled ? (
              <ActionButton icon="power" onClick={() => void run(current.id, "disable")} busy={action.busy || isQuickBusy(current.id)} disabled={isUpdatingThis}>
                停用增强插件
              </ActionButton>
            ) : (
              <ActionButton
                variant="primary"
                icon="power"
                onClick={() => void run(current.id, "enable")}
                busy={action.busy || isQuickBusy(current.id)}
                disabled={safeMode || isUpdatingThis}
              >
                启用增强插件
              </ActionButton>
            )}
            {!current.enabled && !current.compatible ? (
              <ActionButton icon="alert" onClick={() => setConfirmForce(true)} busy={action.busy || isQuickBusy(current.id)} disabled={safeMode || isUpdatingThis}>
                强制启用
              </ActionButton>
            ) : null}
          </div>
        </div>
        {meta.shortDescription ? <p className="plugins-detail-desc">{current.description || meta.shortDescription}</p> : null}

        <div className="plugin-detail-entry" data-ekd-plugin-entry-guide="true">
          <strong>在哪里用</strong>
          <span>{meta.entryHint}</span>
        </div>

        {toastBanner}
        {autoAttachDialog}
        {updateConfirmModal}
        {extBridgeSetupModal}
        {syncNotice}
        {updateCheckError ? (
          <ErrorNotice message={updateCheckError} onDismiss={() => setUpdateCheckError(null)} />
        ) : null}
        {action.error ? (
          <ErrorNotice message={errorMessage(action.error)} recovery={errorRecovery(action.error)} onDismiss={action.clearError} />
        ) : null}

        {hasUpdate && currentUpdate ? (
          <section className="plugin-update-card" aria-label="官方扩展更新" data-ekd-plugin-update={current.id}>
            <div className="plugin-update-head">
              <div>
                <strong>发现新版本 v{currentUpdate.latestVersion}</strong>
                <span className="plugin-update-meta num">
                  v{current.version} → v{currentUpdate.latestVersion}
                  {currentUpdate.archiveBytes ? ` · ${fmtBytes(currentUpdate.archiveBytes)}` : ""}
                  {currentUpdate.publishedAt ? ` · ${fmtDateTime(currentUpdate.publishedAt)}` : ""}
                </span>
              </div>
              {currentUpdate.canApply ? (
                <ActionButton
                  variant="primary"
                  icon="download"
                  onClick={() => {
                    setModalError(null);
                    setUpdateConfirmId(current.id);
                  }}
                  busy={isUpdatingThis}
                  disabled={updateOperationsBusy || checkingUpdates || action.busy || isQuickBusy(current.id)}
                >
                  {isUpdatingThis ? "正在更新…" : `更新到 v${currentUpdate.latestVersion}`}
                </ActionButton>
              ) : null}
            </div>
            {currentUpdate.releaseNotes ? (
              <p className="plugin-update-notes">{currentUpdate.releaseNotes}</p>
            ) : null}
            {!currentUpdate.canApply && currentUpdate.cannotApplyReason ? (
              <InfoNote tone="warn">
                <p>{currentUpdate.cannotApplyReason}</p>
              </InfoNote>
            ) : null}
          </section>
        ) : null}

        {current.error ? <PluginFaultNotice reason={current.error} /> : null}
        {current.platformLimitations?.length ? <WindowsPluginReopen host={host} /> : null}
        {!current.enabled && !current.compatible ? (
          <InfoNote tone="warn">
            <p>这个增强插件没有声明当前宿主版本，默认不会启用。强制启用后它会以未验证状态运行。</p>
          </InfoNote>
        ) : null}
        {confirmForce ? (
          <PluginModal
            title="确认强制启用"
            subtitle={meta.displayName}
            icon="alert"
            tone="danger"
            busy={action.busy || syncing}
            onClose={() => setConfirmForce(false)}
            onConfirm={() => void forceEnable(current.id)}
            dataAttr={{ "data-ekd-force-enable-modal": current.id }}
          >
            <p className="plugin-modal-desc">
              强制启用「{meta.displayName}」意味着让一个尚未在当前宿主版本验证的增强插件运行，它可能读取你的会话内容。确认继续？
            </p>
            <div className="plugin-modal-actions">
              <ActionButton variant="quiet" onClick={() => setConfirmForce(false)} disabled={action.busy || syncing}>
                取消
              </ActionButton>
              <ActionButton variant="danger" icon="check" onClick={() => void forceEnable(current.id)} busy={action.busy || syncing}>
                确认强制启用
              </ActionButton>
            </div>
          </PluginModal>
        ) : null}

        {current.id === KCT_PLUGIN_ID ? (
          <KctMigrationPanel pluginEnabled={current.enabled} onMigrated={() => plugins.reload()} />
        ) : null}
        {current.id === MONITOR_PLUGIN_ID ? (
          <MonitorMigrationPanel show={!current.enabled || current.state === "BLOCKED"} onMigrated={() => plugins.reload()} />
        ) : null}
        {current.hasSettings && current.enabled ? (
          <PluginSettingsPanel plugin={current} onRevisionMismatch={() => plugins.reload()} />
        ) : null}
        {current.hasSettings && !current.enabled ? (
          <div className="plugin-settings-disabled">
            <p className="panel-note">启用增强插件后即可在这里调整配置。</p>
            <ActionButton
              variant="primary"
              icon="power"
              onClick={() => void run(current.id, "enable")}
              busy={action.busy || syncing}
              disabled={safeMode}
            >
              立即启用
            </ActionButton>
          </div>
        ) : null}

        <PluginCredentials plugin={current} />

        <div className="plugin-details-stack">
          <details className="plugin-details-disclosure">
            <summary>
              <span>权限与能力</span>
              <span className="plugin-disclosure-meta">
                <span className="num">{capabilities.length} 项{ungranted.length > 0 ? ` · ${ungranted.length} 项未授权` : ""}</span>
                <Icon name="chevronDown" size={14} className="plugin-disclosure-chevron" />
              </span>
            </summary>
            <div className="plugin-details-body">
              {capabilities.length === 0 ? (
                <p className="panel-note">这个增强插件没有获得任何能力，只能显示自己的界面。</p>
              ) : (
                <ul className="capability-list">
                  {capabilities.map(name => {
                    const label = capabilityLabel(name);
                    return (
                      <li key={name}>
                        <Icon name="check" size={14} />
                        <div>
                          <CapabilityTitle name={name} privileged={privileged} />
                          <p>{label.detail}</p>
                          <CapabilityPlatformNotes name={name} limitations={current.platformLimitations} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {ungranted.length > 0 ? (
                <InfoNote tone="warn">
                  <p>
                    当前不可用的能力
                    {ungranted.map((name, index) => (
                      <span key={name}>{index === 0 ? " · " : "、"}{capabilityLabel(name).title}{privileged.includes(name) ? "（高权限）" : ""}</span>
                    ))}。
                  </p>
                  {ungranted.map(name => <CapabilityPlatformNotes key={name} name={name} limitations={current.platformLimitations} />)}
                </InfoNote>
              ) : null}
            </div>
          </details>

          <details className="plugin-details-disclosure">
            <summary>
              <span>插件信息与开源许可</span>
              <span className="plugin-disclosure-meta">
                <span className="num">{current.license || "未声明"}</span>
                <Icon name="chevronDown" size={14} className="plugin-disclosure-chevron" />
              </span>
            </summary>
            <div className="plugin-details-body">
              <dl className="rail-facts">
                <div><dt>作者</dt><dd>{current.author || "未声明"}</dd></div>
                {current.apiVersion ? <div><dt>插件 API</dt><dd className="num">v{current.apiVersion}</dd></div> : null}
                <div>
                  <dt>来源</dt>
                  <dd>{current.source === "BUNDLED" ? (current.official ? "官方签名发布，完整性已校验" : "官方目录") : "本地安装"}</dd>
                </div>
                <div>
                  <dt>许可证</dt>
                  <dd>{current.license || "未声明"}</dd>
                </div>
                <div>
                  <dt>适用宿主</dt>
                  <dd className="num">{(current.hostVersions ?? []).join(", ") || "未声明"}</dd>
                </div>
                <div>
                  <dt>版本检验</dt>
                  <dd>{current.compatible ? "通过" : "未在此版本验证"}</dd>
                </div>
                {current.updatedAt ? (
                  <div>
                    <dt>最近变化</dt>
                    <dd className="num">{fmtDateTime(current.updatedAt)}</dd>
                  </div>
                ) : null}
              </dl>
              <PluginUpstreamInfo upstream={current} />
              <PluginLegalFiles key={`${current.id}/${current.installedAt ?? ""}/${current.version}/${current.updatedAt ?? ""}`} plugin={current} />
            </div>
          </details>

          <details className="plugin-details-disclosure">
            <summary>
              <span>活动记录</span>
              <span className="plugin-disclosure-meta">
                <span className="num">{activity.data?.length ?? 0} 条</span>
                <Icon name="chevronDown" size={14} className="plugin-disclosure-chevron" />
              </span>
            </summary>
            <div className="plugin-details-body">
              {activity.loading ? (
                <SkeletonRows rows={3} cols={3} />
              ) : activity.error ? (
                <PageError error={activity.error} />
              ) : (activity.data ?? []).length === 0 ? (
                <p className="panel-note">还没有记录。启用、停用和增强插件发起的动作都会记录在这里。</p>
              ) : (
                <ul className="activity-list">
                  {(activity.data ?? []).map((item: PluginActivity) => (
                    <li key={item.id}>
                      <span className="num">{fmtDateTime(item.at)}</span>
                      <Badge tone="neutral">{ACTIVITY_LABELS[item.kind] ?? item.kind}</Badge>
                      <span>{item.detail}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        </div>

        <div className="plugin-danger-bar">
          <p className="panel-note">
            卸载会删除扩展文件及其本地数据；官方扩展卸载后可随时在目录中重新安装。
          </p>
          <ActionButton
            variant="danger"
            icon="trash"
            onClick={() => setConfirmUninstall(true)}
            busy={action.busy || syncing}
            disabled={isUpdatingThis}
          >
            卸载
          </ActionButton>
        </div>
        {confirmUninstall ? (
          <PluginModal
            title={`卸载「${meta.displayName}」`}
            subtitle="此操作不可撤销"
            icon="trash"
            tone="danger"
            busy={action.busy || syncing}
            onClose={() => setConfirmUninstall(false)}
            dataAttr={{ "data-ekd-uninstall-modal": current.id }}
          >
            <p className="plugin-modal-desc">
              卸载会删除「{meta.displayName}」的扩展文件及其本地数据。
              {hasScheduler ? "该扩展创建的定时任务也可选择保留或一并删除。" : ""}
            </p>
            <p className="plugin-modal-trust">
              官方扩展卸载后不会自动恢复，需要时可随时从插件目录重新安装。
            </p>
            <div className="plugin-modal-actions">
              <ActionButton variant="quiet" onClick={() => setConfirmUninstall(false)} disabled={action.busy || syncing}>
                取消
              </ActionButton>
              {hasScheduler ? (
                <ActionButton
                  onClick={() => void run(current.id, "uninstall", { deleteData: false })}
                  busy={action.busy || syncing}
                  disabled={isUpdatingThis}
                >
                  仅卸载，保留任务
                </ActionButton>
              ) : null}
              <ActionButton
                variant="danger"
                icon="trash"
                onClick={() => void run(current.id, "uninstall", { deleteData: true })}
                busy={action.busy || syncing}
                disabled={isUpdatingThis}
              >
                {hasScheduler ? "卸载并删除任务数据" : "确认卸载"}
              </ActionButton>
            </div>
          </PluginModal>
        ) : null}
      </div>
    );
  }

  const availableUpdatesCount = Object.values(updateItems).filter(item => item.updateAvailable).length;
  const batchUpdateTargets = collectPluginUpdateTargets(items, updateItems);
  const blockedUpdatesCount = Object.values(updateItems).filter(item => item.updateAvailable && !item.canApply).length;
  const catalogViewModel = buildCatalogGroups({
    installedPlugins: items,
    updateItems,
    multiSessionEnabled: addonFeatures?.multiSession === true,
    statusFilter,
    categoryFilter,
  });

  const officialConfirmItem = officialConfirmId ? updateItems[officialConfirmId] ?? null : null;

  const extBridgeStatusKnown = !browserExtRecord || !browserExtRecord.enabled || extBridgeState !== null;
  const showBrowserExtSpotlight =
    !coldLoading
    && !safeMode
    && !spotlightDismissed
    && extBridgeStatusKnown
    && !isExtBridgeReady(extBridgeState)
    && Boolean(browserExtRecord || updateItems[BROWSER_EXT_PLUGIN_ID]);

  function renderCatalogCard(card: CatalogCardItem) {
    if (card.kind === "installed-plugin") {
      const { plugin, meta, update } = card;
      const hasUpdate = Boolean(update?.updateAvailable);
      const isFaulted = plugin.state === "FAULTED" || plugin.state === "CORRUPT" || plugin.state === "BLOCKED";
      const isUpdating = updatingPluginId === plugin.id;
      const isBrowserExt = isExtBridgePlugin(plugin);
      const bridgeReady = isBrowserExt ? isExtBridgeReady(extBridgeState) : false;
      const bridgeToggleChecked = isBrowserExt
        ? Boolean(plugin.enabled && (extBridgeState ? extBridgeState.enabled : true))
        : Boolean(plugin.enabled);
      const bridgeSibling = isBrowserExt ? extBridgeState?.runtime?.systemProxy?.siblingOwner : null;
      const badge = isFaulted
        ? { label: "异常", tone: "error" as const }
        : hasUpdate
          ? { label: "可更新", tone: "update" as const }
          : isBrowserExt && plugin.enabled && extBridgeState
            ? bridgeSibling
              ? { label: `由 ${bridgeSibling.appName || "KimiWork +"} 代理`, tone: "warn" as const }
              : !extBridgeState.enabled
                ? { label: "未接入", tone: "warn" as const }
                : !extBridgeState.runtime?.cert?.trusted
                  ? { label: "待信任证书", tone: "warn" as const }
                  : bridgeReady
                    ? { label: "已接入", tone: "ok" as const }
                    : null
            : null;
      return (
        <li
          key={card.id}
          ref={node => {
            if (node) rowRefs.current.set(plugin.id, node);
            else rowRefs.current.delete(plugin.id);
          }}
          className={`plugin-card is-clickable ${bridgeToggleChecked ? "is-enabled" : ""} ${isFaulted ? "is-faulted" : ""}`}
          data-ekd-plugin-card={plugin.id}
          data-ekd-card-state="installed"
          tabIndex={0}
          onClick={() => openDetail(plugin.id)}
          onKeyDown={event => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              openDetail(plugin.id);
            }
          }}
        >
          <div className="plugin-card-top">
            <div className="plugin-card-title-wrap">
              <span className="plugin-card-icon" aria-hidden="true">
                <Icon name={isFaulted ? "alert" : meta.icon} size={15} />
              </span>
              <strong className="plugin-card-name" title={meta.displayName}>{meta.displayName}</strong>
              {badge ? (
                <span className={`plugin-card-badge is-${badge.tone}`}>{badge.label}</span>
              ) : null}
            </div>
            <div
              className="plugin-card-control"
              onClick={event => event.stopPropagation()}
              onKeyDown={event => event.stopPropagation()}
            >
              {canQuickToggle(plugin) ? (
                <Toggle
                  hideLabel
                  label={bridgeToggleChecked ? `停用「${meta.displayName}」` : `启用「${meta.displayName}」`}
                  checked={bridgeToggleChecked}
                  disabled={isPluginToggleDisabled({
                    pluginId: plugin.id,
                    enabled: bridgeToggleChecked,
                    safeMode,
                    quickBusyIds,
                    updatingPluginId: updatingPluginId ?? installingOfficialId ?? (batchUpdateRunning ? "batch" : null),
                    detailBusyForPlugin: (detailActive && selected === plugin.id && action.busy) || extBridgeSetupBusy,
                  })}
                  onChange={next => void quickToggle(plugin, next)}
                />
              ) : (
                <button
                  type="button"
                  className="plugin-card-action"
                  onClick={() => openDetail(plugin.id)}
                >
                  查看
                </button>
              )}
            </div>
          </div>
          <p className="plugin-card-desc" title={meta.shortDescription}>{meta.shortDescription}</p>
          <div className="plugin-card-foot">
            <span className="plugin-card-entry" title={`入口：${meta.entryHint}`}>入口：{meta.entryHint}</span>
            {hasUpdate && update ? (
              <button
                type="button"
                className="plugin-card-link is-update"
                disabled={isUpdating || updateOperationsBusy || installingOfficialId !== null}
                onClick={event => {
                  event.stopPropagation();
                  setModalError(null);
                  setUpdateConfirmId(plugin.id);
                }}
              >
                {isUpdating ? "更新中…" : `更新 v${update.latestVersion}`}
              </button>
            ) : isBrowserExt && extBridgeStatusKnown && !bridgeReady ? (
              <button
                type="button"
                className="plugin-card-link is-update"
                disabled={safeMode || extBridgeSetupBusy}
                onClick={event => {
                  event.stopPropagation();
                  void openExtBridgeSetupModal(plugin.id, "toggle");
                }}
              >
                配置接入 ›
              </button>
            ) : plugin.hasSettings ? (
              <button
                type="button"
                className="plugin-card-link"
                onClick={event => {
                  event.stopPropagation();
                  openDetail(plugin.id);
                }}
              >
                设置 ›
              </button>
            ) : null}
          </div>
        </li>
      );
    }

    if (card.kind === "builtin-feature") {
      const { meta, enabled } = card;
      return (
        <li
          key={card.id}
          className={`plugin-card ${enabled ? "is-enabled" : ""}`}
          data-ekd-plugin-card={card.id}
          data-ekd-card-state={enabled ? "installed" : "available"}
        >
          <div className="plugin-card-top">
            <div className="plugin-card-title-wrap">
              <span className="plugin-card-icon" aria-hidden="true">
                <Icon name={meta.icon} size={15} />
              </span>
              <strong className="plugin-card-name" title={meta.displayName}>{meta.displayName}</strong>
            </div>
            <div className="plugin-card-control">
              {enabled ? (
                <Toggle
                  hideLabel
                  label="关闭「会话并排」"
                  checked
                  disabled={!host || featureBusy}
                  onChange={next => void toggleMultiSession(next)}
                />
              ) : (
                <button
                  type="button"
                  className="plugin-card-action"
                  disabled={!host || featureBusy}
                  title={host ? "开启会话并排" : "请在 Kimi Code 桌面端开启"}
                  onClick={() => {
                    setModalError(null);
                    setFeatureConfirmOpen(true);
                  }}
                >
                  {featureBusy ? "开启中…" : "开启"}
                </button>
              )}
            </div>
          </div>
          <p className="plugin-card-desc" title={meta.shortDescription}>{meta.shortDescription}</p>
          <div className="plugin-card-foot">
            <span className="plugin-card-entry" title={`入口：${meta.entryHint}`}>入口：{meta.entryHint}</span>
          </div>
        </li>
      );
    }

    const { update: item, meta } = card;
    const catalogView = describeOfficialCatalogItem(item, effectiveUpdates?.state);
    const isInstalling = installingOfficialId === item.pluginId;
    return (
      <li
        key={card.id}
        className="plugin-card"
        data-ekd-plugin-card={item.pluginId}
        data-ekd-catalog-plugin={item.pluginId}
        data-ekd-card-state="available"
        data-ekd-catalog-installable={catalogView.blocked ? "false" : "true"}
      >
        <div className="plugin-card-top">
          <div className="plugin-card-title-wrap">
            <span className="plugin-card-icon" aria-hidden="true">
              <Icon name={meta.icon} size={15} />
            </span>
            <strong className="plugin-card-name" title={meta.displayName}>{meta.displayName}</strong>
          </div>
          <div className="plugin-card-control">
            <button
              type="button"
              className="plugin-card-action"
              disabled={safeMode || catalogView.blocked || installingOfficialId !== null || updateOperationsBusy}
              title={catalogView.blockedReason ?? `安装「${meta.displayName}」`}
              onClick={() => {
                setModalError(null);
                setOfficialConfirmId(item.pluginId);
              }}
            >
              {isInstalling ? "安装中…" : catalogView.actionLabel}
            </button>
          </div>
        </div>
        <p className="plugin-card-desc" title={meta.shortDescription}>{meta.shortDescription}</p>
        <div className="plugin-card-foot">
          <span className="plugin-card-entry" title={`入口：${meta.entryHint}`}>入口：{meta.entryHint}</span>
        </div>
      </li>
    );
  }

  return (
    <div className="ekds-plugins">
      <div className="plugins-toolbar" data-ekd-plugins-toolbar="true">
        <div className="plugins-toolbar-left">
          <span className="plugins-summary" data-ekd-plugins-summary="true">
            {coldLoading ? "加载中…" : `已安装 ${catalogViewModel.installedCount} · 未安装 ${catalogViewModel.availableCount}`}
          </span>
          <div className="plugins-filter-pills" role="tablist" aria-label="按安装状态筛选">
            {([
              ["all", "全部"],
              ["installed", "已安装"],
              ["available", "未安装"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={statusFilter === key}
                className={`plugins-pill ${statusFilter === key ? "is-active" : ""}`}
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="plugins-toolbar-actions">
          {batchUpdateTargets.length > 0 ? (
            <button
              type="button"
              className="plugins-tool-btn is-primary"
              data-ekd-update-all="true"
              onClick={() => {
                setBatchUpdateResult(null);
                setModalError(null);
                setBatchUpdateConfirmOpen(true);
              }}
              disabled={checkingUpdates || updateOperationsBusy || installingOfficialId !== null || quickBusyIds.length > 0}
            >
              <Icon name="download" size={13} />
              <span>{batchUpdateRunning ? "批量更新中…" : `全部更新（${batchUpdateTargets.length}）`}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="plugins-tool-btn"
            onClick={() => void checkUpdates()}
            disabled={checkingUpdates || updateOperationsBusy || installingOfficialId !== null}
          >
            <Icon name="refresh" size={13} />
            <span>{checkingUpdates ? "检查中…" : "检查更新"}</span>
            {availableUpdatesCount > 0 ? <span className="plugin-update-dot" aria-label={`有 ${availableUpdatesCount} 个更新`} /> : null}
          </button>
          <button
            type="button"
            className="plugins-tool-btn"
            aria-expanded={installOpen}
            title="安装本地增强插件"
            onClick={() => (installOpen ? closeInstall() : setInstallOpen(true))}
            disabled={safeMode || previewBusy || pickerBusy !== null || action.busy || syncing || updateOperationsBusy}
          >
            <Icon name="plus" size={13} />
            <span>本地安装</span>
          </button>
        </div>
      </div>

      <div className="plugins-cat-bar" role="tablist" aria-label="按使用场景筛选" data-ekd-category-bar="true">
        <button
          type="button"
          role="tab"
          aria-selected={categoryFilter === "all"}
          className={`plugins-cat-pill ${categoryFilter === "all" ? "is-active" : ""}`}
          onClick={() => setCategoryFilter("all")}
        >
          全部
        </button>
        {PLUGIN_CATEGORIES.map(cat => (
          <button
            key={cat.key}
            type="button"
            role="tab"
            aria-selected={categoryFilter === cat.key}
            className={`plugins-cat-pill ${categoryFilter === cat.key ? "is-active" : ""}`}
            onClick={() => setCategoryFilter(cat.key)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {toastBanner}
      {batchUpdateResult?.failed.length ? (
        <ErrorNotice
          message={`${batchUpdateResult.failed.length} 个扩展更新失败：${batchUpdateResult.failed.map(item => {
            const name = resolveExtensionMeta(item.id, { name: item.name }).displayName;
            return `${name}：${item.message}`;
          }).join("；")}`}
          onDismiss={() => setBatchUpdateResult(null)}
        />
      ) : null}
      {updateCheckError ? <ErrorNotice message={updateCheckError} onDismiss={() => setUpdateCheckError(null)} /> : null}
      {autoAttachDialog}
      {updateConfirmModal}
      {extBridgeSetupModal}
      {syncNotice}
      {safeMode ? (
        <InfoNote tone="warn">
          <p>安全模式已开启。所有增强插件都已停用，安装与启用都会被拒绝。关闭安全模式后可以重新启用。</p>
        </InfoNote>
      ) : null}

      {showBrowserExtSpotlight ? (
        <div className="plugin-spotlight" data-ekd-browser-ext-spotlight="true">
          <div className="plugin-spotlight-copy">
            <div className="plugin-spotlight-title">
              <Icon name="external" size={14} />
              <strong>新能力 · 浏览器扩展桥接</strong>
              <span className="plugin-card-badge is-update">Chrome / Edge</span>
            </div>
            <p>
              把 Kimi Code 已配置的全部或自选模型直接接入官方 Kimi 浏览器扩展侧边栏，支持网页划词替换，并与 KimiWork+ 零冲突共存。
            </p>
          </div>
          <div className="plugin-spotlight-actions">
            <ActionButton
              variant="quiet"
              onClick={dismissBrowserExtSpotlight}
              disabled={extBridgeSetupBusy || installingOfficialId === BROWSER_EXT_PLUGIN_ID}
            >
              不再提示
            </ActionButton>
            {browserExtRecord ? (
              <ActionButton
                variant="primary"
                onClick={() => void openExtBridgeSetupModal(browserExtRecord.id, "toggle")}
                disabled={extBridgeSetupBusy}
              >
                配置并开启
              </ActionButton>
            ) : (
              <ActionButton
                variant="primary"
                onClick={() => {
                  setModalError(null);
                  setOfficialConfirmId(BROWSER_EXT_PLUGIN_ID);
                }}
                disabled={installingOfficialId !== null || updateOperationsBusy}
              >
                {installingOfficialId === BROWSER_EXT_PLUGIN_ID ? "安装中…" : "安装并开启"}
              </ActionButton>
            )}
          </div>
        </div>
      ) : null}

      {installOpen ? (
        <Panel title={preview ? "确认能力并安装" : "安装本地增强插件"}>
          {preview ? (
            <>
              {preview.description ? <p className="panel-note">{preview.description}</p> : null}
              <dl className="rail-facts">
                <div>
                  <dt>增强插件</dt>
                  <dd>{preview.name || preview.id}</dd>
                </div>
                <div>
                  <dt>版本</dt>
                  <dd className="num">{preview.version}</dd>
                </div>
                <div><dt>插件 API</dt><dd className="num">v{preview.apiVersion}</dd></div>
                <div>
                  <dt>作者</dt>
                  <dd>{preview.author || "未声明"}</dd>
                </div>
                <div>
                  <dt>许可证</dt>
                  <dd>{preview.license || "未声明"}</dd>
                </div>
                <div>
                  <dt>适用宿主</dt>
                  <dd className="num">{preview.hostVersions.join(", ") || "未声明"}</dd>
                </div>
              </dl>
              <PluginUpstreamInfo upstream={preview} />
              {preview.platformLimitations?.length ? <WindowsPluginReopen host={host} /> : null}
              <InfoNote tone="warn">
                <p><strong>安装第三方增强插件前请确认信任边界</strong></p>
                <p>第三方增强插件运行在当前桌面界面中，与 KimiCode+ 共享同一运行环境，没有独立的系统沙箱：除当前界面会话内容外，还可能触及本机的增强能力与接口。因此只安装来源完全可信的插件。下面的能力清单用于声明与管理插件能调用哪些接口，不能替代你对插件代码的信任审查。</p>
              </InfoNote>
              {preview.installed ? (
                <InfoNote tone="warn">
                  <p>这个增强插件已经安装过。继续安装会替换它的文件，并按你下面勾选的能力重新授权；增强插件会保持停用，需要再手动启用。</p>
                </InfoNote>
              ) : null}
              {!preview.compatible ? (
                <InfoNote tone="warn">
                  <p>增强插件没有声明当前宿主版本。安装后需要"强制启用"才能运行，请先确认它可信。</p>
                </InfoNote>
              ) : null}
              {preview.capabilities.length === 0 ? (
                <p className="panel-note">这个增强插件没有申请任何能力，只能显示自己的界面。</p>
              ) : (
                <>
                  <p className="panel-note">勾选你愿意授予的能力。未勾选的能力增强插件无法使用。</p>
                  <ul className="capability-list">
                    {preview.capabilities.map(name => {
                      const label = capabilityLabel(name);
                      return (
                        <li key={name}>
                          <label className="capability-choice">
                            <input
                              type="checkbox"
                              checked={granted.includes(name)}
                              disabled={action.busy || syncing}
                              onChange={event => {
                                const checked = event.target.checked;
                                setGranted(current => checked ? [...current, name] : current.filter(item => item !== name));
                                if (previewPrivileged.includes(name)) setConfirmPrivileged(false);
                              }}
                            />
                            <span>
                              <CapabilityTitle name={name} privileged={previewPrivileged} />
                              <span className="capability-detail">{label.detail}</span>
                              <CapabilityPlatformNotes name={name} limitations={preview.platformLimitations} />
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {needsPrivilegeConfirmation ? (
                    <InfoNote tone="warn">
                      <p><strong>授予高权限前请确认来源</strong></p>
                      <p>高权限允许增强插件直接操作你勾选的宿主功能。请确认你信任插件来源和代码。</p>
                      <label className="capability-choice">
                        <input type="checkbox" checked={confirmPrivileged} disabled={action.busy || syncing}
                          onChange={event => setConfirmPrivileged(event.target.checked)} />
                        <span>我信任该插件来源，确认授予上述高权限能力</span>
                      </label>
                    </InfoNote>
                  ) : null}
                  {granted.length < preview.capabilities.length ? (
                    <InfoNote tone="warn">
                      <p>你只授予了 {granted.length} / {preview.capabilities.length} 项能力。</p>
                    </InfoNote>
                  ) : null}
                </>
              )}
            </>
          ) : (
            <>
              <Field label="增强插件文件夹或 zip 路径" htmlFor="plugin-install-path" hint="只从你选择的本地位置安装。安装后增强插件保持停用，确认能力后再启用。">
                <input
                  id="plugin-install-path"
                  className="input"
                  value={installPath}
                  disabled={previewBusy || pickerBusy !== null}
                  onChange={event => setInstallPath(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === "Enter") void inspect();
                  }}
                  placeholder="/Users/你/增强插件目录 或 增强插件.zip"
                />
              </Field>
              {host ? (
                <div className="inline-actions">
                  <ActionButton onClick={() => void pickInstallPath("directory")} busy={pickerBusy === "directory"}
                    disabled={previewBusy || pickerBusy === "zip"}>选择插件文件夹</ActionButton>
                  <ActionButton onClick={() => void pickInstallPath("zip")} busy={pickerBusy === "zip"}
                    disabled={previewBusy || pickerBusy === "directory"}>选择 .zip 包</ActionButton>
                </div>
              ) : null}
            </>
          )}
          {installError ? <ErrorNotice message={installError} onDismiss={() => setInstallError(null)} /> : null}
          {action.error ? <ErrorNotice message={errorMessage(action.error)} onDismiss={action.clearError} /> : null}
          <div className="inline-actions">
            {preview ? (
              <>
                <ActionButton variant="primary" icon="check" onClick={() => void install()} busy={action.busy || syncing}
                  disabled={needsPrivilegeConfirmation && !confirmPrivileged}>
                  授予 {granted.length} 项能力并安装
                </ActionButton>
                <ActionButton variant="quiet" onClick={() => { setPreview(null); setGranted([]); setConfirmPrivileged(false); action.clearError(); }}
                  disabled={action.busy || syncing}>
                  重新选择
                </ActionButton>
              </>
            ) : (
              <ActionButton variant="primary" icon="check" onClick={() => void inspect()} busy={previewBusy} disabled={pickerBusy !== null}>
                检查增强插件包
              </ActionButton>
            )}
            <ActionButton variant="quiet" onClick={closeInstall} disabled={previewBusy || pickerBusy !== null || action.busy || syncing}>
              取消
            </ActionButton>
          </div>
        </Panel>
      ) : null}

      {quickError ? <ErrorNotice message={quickError} onDismiss={() => setQuickError(null)} /> : null}

      {coldLoading ? (
        <div className="plugin-card-grid" data-ekd-plugin-skeleton="true" aria-busy="true" aria-label="正在加载扩展目录">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="plugin-card-skeleton" aria-hidden="true">
              <div className="plugin-skel-row">
                <span className="plugin-skel-bar is-title" />
                <span className="plugin-skel-bar is-pill" />
              </div>
              <span className="plugin-skel-bar is-line" />
              <span className="plugin-skel-bar is-short" />
            </div>
          ))}
        </div>
      ) : plugins.error && !effectivePluginsData ? (
        <PageError error={plugins.error} />
      ) : catalogViewModel.sections.length === 0 ? (
        <EmptyState icon="plugins" title={statusFilter === "installed" ? "还没有已安装的增强插件" : "还没有匹配的增强插件"}>
          <p>
            {statusFilter === "installed"
              ? "你可以切换到「全部」按需安装官方签名扩展，或从本地文件夹/压缩包安装。"
              : "核心功能不依赖任何增强插件。你可以拉取官方签名目录按需在线安装，或从本地文件夹/压缩包安装。"}
          </p>
          <div className="inline-actions">
            {statusFilter !== "all" || categoryFilter !== "all" ? (
              <ActionButton
                onClick={() => {
                  setStatusFilter("all");
                  setCategoryFilter("all");
                }}
              >
                查看全部扩展
              </ActionButton>
            ) : (
              <ActionButton
                variant="primary"
                icon="download"
                onClick={() => void checkUpdates()}
                busy={checkingUpdates}
                disabled={updatingPluginId !== null || installingOfficialId !== null || batchUpdateRunning}
              >
                检查更新
              </ActionButton>
            )}
          </div>
        </EmptyState>
      ) : (
        <div className="plugin-sections" data-ekd-official-catalog="true">
          {catalogViewModel.sections.map(section => (
            <section
              key={section.key}
              className={`plugin-section is-${section.key}`}
              data-ekd-catalog-section={section.key}
            >
              <div className="plugin-section-head">
                <h2>{section.label}</h2>
                <span className="plugin-section-count">{section.count}</span>
              </div>
              {section.key === "installed" ? (
                <ul className="plugin-card-grid">
                  {section.items.map(card => renderCatalogCard(card))}
                </ul>
              ) : (
                <div className="plugin-groups">
                  {section.groups.map(group => (
                    <div
                      key={group.key}
                      className="plugin-group"
                      data-ekd-catalog-group={group.key}
                    >
                      <div className="plugin-group-head">
                        <h3>{group.label}</h3>
                        <span className="plugin-group-count">{group.items.length}</span>
                      </div>
                      <ul className="plugin-card-grid">
                        {group.items.map(card => renderCatalogCard(card))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {batchUpdateConfirmOpen ? (
        <PluginModal
          title={`全部更新 ${batchUpdateTargets.length} 个扩展`}
          subtitle="官方签名 · 一次确认"
          icon="download"
          busy={batchUpdateRunning}
          onClose={() => {
            if (batchUpdateRunning) return;
            setBatchUpdateConfirmOpen(false);
            setModalError(null);
          }}
          onConfirm={() => void updateAllPlugins(batchUpdateTargets)}
          confirmDisabled={batchUpdateRunning || batchUpdateTargets.length === 0}
          dataAttr={{ "data-ekd-update-all-modal": "true" }}
        >
          <p className="plugin-modal-desc">将按顺序更新以下扩展，配置与本地数据会保留，无需逐个点击。</p>
          <ul className="plugin-batch-update-list">
            {batchUpdateTargets.map(({ plugin, update }) => {
              const meta = resolveExtensionMeta(plugin.id, plugin);
              const active = updatingPluginId === plugin.id;
              return (
                <li key={plugin.id} data-ekd-update-all-item={plugin.id}>
                  <span>{meta.displayName}</span>
                  <span className="num">v{plugin.version} → v{update.latestVersion}{active ? " · 更新中…" : ""}</span>
                </li>
              );
            })}
          </ul>
          {blockedUpdatesCount > 0 ? (
            <InfoNote tone="warn"><p>另有 {blockedUpdatesCount} 个更新暂不可应用，已跳过，可在对应扩展详情查看原因。</p></InfoNote>
          ) : null}
          {batchUpdateRunning ? (
            <p className="plugin-modal-trust" role="status" aria-live="polite">
              正在更新 {Math.min(batchUpdateProgress.completed + 1, batchUpdateProgress.total)} / {batchUpdateProgress.total}：{batchUpdateProgress.name}
            </p>
          ) : (
            <p className="plugin-modal-trust">全部通过官方签名接口校验。若某一项失败，其余扩展仍会继续更新，最后统一显示结果。</p>
          )}
          {modalError ? <ErrorNotice message={modalError} onDismiss={() => setModalError(null)} /> : null}
          <div className="plugin-modal-actions">
            <ActionButton
              variant="quiet"
              onClick={() => setBatchUpdateConfirmOpen(false)}
              disabled={batchUpdateRunning}
            >
              取消
            </ActionButton>
            <ActionButton
              variant="primary"
              icon="download"
              onClick={() => void updateAllPlugins(batchUpdateTargets)}
              busy={batchUpdateRunning}
              disabled={batchUpdateRunning || batchUpdateTargets.length === 0}
            >
              {batchUpdateRunning ? "正在更新…" : `确认全部更新（${batchUpdateTargets.length}）`}
            </ActionButton>
          </div>
        </PluginModal>
      ) : null}

      {officialConfirmItem ? (() => {
        const meta = resolveExtensionMeta(officialConfirmItem.pluginId, {
          name: officialConfirmItem.name,
          description: officialConfirmItem.description,
          category: officialConfirmItem.category,
          entryHint: officialConfirmItem.entryHint,
        });
        const isInstalling = installingOfficialId === officialConfirmItem.pluginId;
        const versionText = officialConfirmItem.latestVersion ? `v${officialConfirmItem.latestVersion}` : "最新版";
        return (
          <PluginModal
            title={`安装「${meta.displayName}」`}
            subtitle={`官方签名 · ${versionText}`}
            icon={meta.icon}
            busy={isInstalling}
            onClose={() => {
              setOfficialConfirmId(null);
              setModalError(null);
            }}
            onConfirm={() => void applyOfficialInstall(officialConfirmItem)}
            confirmDisabled={safeMode || isInstalling}
            dataAttr={{ "data-ekd-official-install-modal": officialConfirmItem.pluginId }}
          >
            <p className="plugin-modal-desc">{meta.shortDescription}</p>
            <div className="plugin-modal-entry">
              <strong>装完位置</strong>
              <span>{meta.entryHint}</span>
            </div>
            {modalError ? <ErrorNotice message={modalError} onDismiss={() => setModalError(null)} /> : null}
            <p className="plugin-modal-trust">
              KimiCode+ 官方签名发布，安装后立即生效，随时可关闭或卸载。
            </p>
            <div className="plugin-modal-actions">
              <ActionButton
                variant="quiet"
                onClick={() => {
                  setOfficialConfirmId(null);
                  setModalError(null);
                }}
                disabled={isInstalling}
              >
                取消
              </ActionButton>
              <ActionButton
                variant="primary"
                onClick={() => void applyOfficialInstall(officialConfirmItem)}
                busy={isInstalling}
                disabled={safeMode || isInstalling}
              >
                {isInstalling ? "安装中…" : "确认安装"}
              </ActionButton>
            </div>
          </PluginModal>
        );
      })() : null}

      {featureConfirmOpen ? (() => {
        const meta = resolveExtensionMeta(MULTI_SESSION_FEATURE_ID);
        return (
          <PluginModal
            title={`开启「${meta.displayName}」`}
            subtitle="内置扩展"
            icon={meta.icon}
            busy={featureBusy}
            onClose={() => {
              setFeatureConfirmOpen(false);
              setModalError(null);
            }}
            onConfirm={() => void toggleMultiSession(true)}
            confirmDisabled={!host || featureBusy}
            dataAttr={{ "data-ekd-feature-confirm": "multiSession" }}
          >
            <p className="plugin-modal-desc">{meta.shortDescription}</p>
            <div className="plugin-modal-entry">
              <strong>装完位置</strong>
              <span>{meta.entryHint}</span>
            </div>
            {modalError ? <ErrorNotice message={modalError} onDismiss={() => setModalError(null)} /> : null}
            <p className="plugin-modal-trust">
              KimiCode+ 官方内置扩展，开启后立即生效，随时可关闭。
            </p>
            <div className="plugin-modal-actions">
              <ActionButton
                variant="quiet"
                onClick={() => {
                  setFeatureConfirmOpen(false);
                  setModalError(null);
                }}
                disabled={featureBusy}
              >
                取消
              </ActionButton>
              <ActionButton
                variant="primary"
                onClick={() => void toggleMultiSession(true)}
                busy={featureBusy}
                disabled={!host || featureBusy}
              >
                {featureBusy ? "开启中…" : "确认开启"}
              </ActionButton>
            </div>
          </PluginModal>
        );
      })() : null}
    </div>
  );
}
