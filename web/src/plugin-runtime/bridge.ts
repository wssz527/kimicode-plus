import {
  PluginError,
  type BridgeCallOptions,
  type PluginNetDownloadInit,
  type PluginNetDownloadResult,
  type ProxyRequestInit,
  type ProxyResponse,
  type RuntimeRequest,
} from "./context.js";

/**
 * The bridge is the only way a plugin reaches the core. Two rules are enforced
 * here rather than in the plugin: the action name must be in the granted list,
 * and the request path is fixed by the runtime so a plugin cannot address
 * another plugin's runtime route.
 */
export interface BridgeOptions {
  token: string;
  granted: string[];
  request: RuntimeRequest;
  afterAuthorization?: (action: string, params: unknown, signal: AbortSignal | undefined, send: (params: unknown, signal?: AbortSignal) => Promise<unknown>) => Promise<unknown>;
}

export interface Bridge {
  call<T = unknown>(action: string, params?: unknown, callOptions?: BridgeCallOptions): Promise<T>;
  fetch(url: string, init?: ProxyRequestInit, callOptions?: BridgeCallOptions): Promise<ProxyResponse>;
  download(url: string, init?: PluginNetDownloadInit, callOptions?: BridgeCallOptions): Promise<PluginNetDownloadResult>;
}

/** Actions that need no capability because they cannot read or change anything. */
const OPEN_ACTIONS = new Set(["runtime.info", "log", "events.poll"]);

/** Vault-backed notifier channel actions authorized by credentials:notifier-channels. */
const NOTIFY_CHANNEL_ACTIONS = new Set([
  "notify.channel.status",
  "notify.channel.save",
  "notify.channel.delete",
  "notify.channel.send",
]);

export function actionAllowed(action: string, granted: string[]): boolean {
  if (OPEN_ACTIONS.has(action)) return true;
  if (action.startsWith("net.")) {
    if (action === "net.download") {
      return granted.some(name => name.startsWith("net:")) && granted.includes("storage:blob");
    }
    if (action === "net.fetch") {
      return granted.some(name => name.startsWith("net:"));
    }
    return false;
  }
  if (action.startsWith("storage.blob.")) return granted.includes("storage:blob");
  if (action.startsWith("storage.")) return granted.includes("storage");
  // Credential names are declared as `credentials:<name>`, so the grant is a
  // pattern rather than a fixed entry. The core still checks the exact name on
  // every call; this check only refuses a plugin that declared no credential.
  if (action.startsWith("credentials.")) return granted.some(name => name.startsWith("credentials:"));
  if (NOTIFY_CHANNEL_ACTIONS.has(action)) {
    return granted.includes("credentials:notifier-channels");
  }
  const capability = ACTION_CAPABILITY[action];
  // An action with no entry in this table is unknown to the runtime, which must
  // refuse rather than forward and rely on the core to catch it.
  return capability !== undefined && granted.includes(capability);
}

const ACTION_CAPABILITY: Record<string, string> = {
  "cache.summary": "metrics:read",
  "cache.sessions": "metrics:read",
  "cache.history": "metrics:read",
  "cache.turns": "metrics:read",
  "quota.balances": "metrics:read",
  "cache.retention": "metrics:read",
  "cache.receipts": "metrics:read",
  "sessions.list": "sessions:read",
  "sessions.view": "sessions:read",
  "sessions.diff": "sessions:read",
  "sessions.contextMedia": "sessions:media",
  "sessions.mediaImage": "sessions:media",
  "sessions.open": "sessions:read",
  "sessions.watch": "sessions:read",
  "sessions.unwatch": "sessions:read",
  "sessions.send": "sessions:send",
  "sessions.create": "sessions:send",
  "config.get": "config:read",
  "config.save": "config:write",
  "ui.popout": "ui:right-panel",

  // API v2. The privilege check is in Go; the runtime only needs to know which
  // grant admits the call so a plugin fails locally instead of on the wire.
  "sessions.approve": "sessions:approve",
  "sessions.abort": "sessions:abort",
  "sessions.history": "sessions:history",
  "attachments.stage": "attachments",
  "attachments.release": "attachments",
  "attachments.send": "attachments",
  "browser.open": "browser:view",
  "browser.navigate": "browser:view",
  "browser.back": "browser:view",
  "browser.forward": "browser:view",
  "browser.reload": "browser:view",
  "browser.openExternal": "browser:view",
  "browser.bounds": "browser:view",
  "browser.visible": "browser:view",
  "browser.extract": "browser:view",
  "browser.adapter": "browser:view",
  "browser.close": "browser:view",
  "planner.threads": "planner:run",
  "planner.models": "planner:run",
  "planner.create": "planner:run",
  "planner.get": "planner:run",
  "planner.configure": "planner:run",
  "planner.rename": "planner:run",
  "planner.send": "planner:run",
  "planner.retry": "planner:run",
  "planner.stop": "planner:run",
  "planner.approve": "planner:run",
  "planner.delete": "planner:run",
  "handoff.preview": "handoff",
  "handoff.commit": "handoff",
  "models.list": "models:read",
  "commands.register": "commands",
  "commands.unregister": "commands",
  "commands.list": "commands",
  "commands.invoke": "commands",
  "schedule.summary": "schedule:summary",
  "schedule.status": "schedule:manage",
  "schedule.list": "schedule:manage",
  "schedule.save": "schedule:manage",
  "schedule.delete": "schedule:manage",
  "schedule.toggle": "schedule:manage",
  "schedule.runNow": "schedule:manage",
  "schedule.runs": "schedule:manage",
  "schedule.markRead": "schedule:manage",
  "schedule.markAllRead": "schedule:manage",
  "schedule.prefs": "schedule:manage",
  "schedule.checkGit": "schedule:manage",
  "schedule.archiveRun": "schedule:manage",

  // Stage 2 core actions (aligned with internal/plugins/capability.go).
  "sessions.prompts": "sessions:read",
  "sessions.wait": "sessions:read",
  "sessions.continue": "sessions:send",
  "tools.list": "sessions:read",
  "mcp.servers": "sessions:read",
  "mcp.test": "mcp:probe",
  "tasks.list": "sessions:read",
  "tasks.watch": "sessions:read",
  "tasks.unwatch": "sessions:read",
  "tasks.stop": "sessions:abort",
  "recovery.get": "metrics:read",
  "recovery.check": "recovery:manage",
  "recovery.watch": "recovery:manage",
  "recovery.unwatch": "recovery:manage",
  "accounts.list": "accounts:read",
  "accounts.refreshQuotas": "accounts:read",
  "accounts.switchPreflight": "accounts:manage",
  "accounts.switch": "accounts:manage",
  "accounts.cancelPending": "accounts:manage",

  // Stage 3A core actions (aligned with internal/plugins/capability.go).
  "agents.pool.get": "config:read",
  "agents.pool.set": "config:agent:write",
  "agents.rules.get": "config:read",
  "agents.rules.set": "config:agent:write",
  "accounts.saveCurrent": "accounts:manage",
  "accounts.beginAdd": "accounts:manage",
  "accounts.completeAdd": "accounts:manage",
  "accounts.rename": "accounts:manage",
  "accounts.delete": "accounts:manage",
  "automation.holds": "automation:hold",
  "automation.hold.set": "automation:hold",
  "automation.get": "metrics:read",
  "automation.set": "automation:manage",
  "keepalive.session.get": "metrics:read",
  "keepalive.session.set": "automation:manage",
  "keepalive.list": "metrics:read",
  "sessions.compact": "automation:manage",
  "providers.modelSuggestion": "models:read",
  "providers.catalogStatus": "models:read",
  "providers.catalogRefresh": "models:read",
  "providers.resolveModelPreview": "models:read",
  "providers.discoverModels": "models:read",
  "providers.updateModel": "models:write",
  "providers.updateModels": "models:write",

  // Stage 4 core actions (aligned with internal/plugins/capability.go).
  "ui.hud": "ui:hud",
  "workspace.worktrees": "workspace:read",
  "workspace.conflicts": "workspace:read",
  "extbridge.status": "extbridge:manage",
  "extbridge.save": "extbridge:manage",
  "extbridge.takeover": "extbridge:manage",
  "extbridge.cert.install": "extbridge:manage",
  "extbridge.cert.uninstall": "extbridge:manage",
  "extbridge.sysproxy.apply": "extbridge:manage",
  "extbridge.sysproxy.restore": "extbridge:manage",
  "extbridge.test": "extbridge:manage",
};

export function createBridge(options: BridgeOptions): Bridge {
  const { token, granted, request, afterAuthorization } = options;

  async function send<T>(action: string, params?: unknown, callOptions?: BridgeCallOptions): Promise<T> {
    if (!actionAllowed(action, granted)) {
      throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有执行 ${action} 的能力`);
    }
    const signal = callOptions?.signal;
    if (signal?.aborted) {
      throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
    }
    const sendAuthorized = async (input: unknown, requestSignal?: AbortSignal) => {
      const result = await request(
        `/plugin-runtime/${encodeURIComponent(action)}`,
        { token, params: input ?? {} },
        requestSignal === signal ? callOptions : { signal: requestSignal },
      );
      return (result as { value?: unknown } | null)?.value;
    };
    const value = afterAuthorization
      ? await afterAuthorization(action, params, signal, sendAuthorized)
      : await sendAuthorized(params, signal);
    if (signal?.aborted) {
      throw new PluginError(409, "PLUGIN_SANDBOX_DISPOSED", "沙箱已销毁");
    }
    return value as T;
  }

  return {
    call: send,
    async fetch(url: string, init?: ProxyRequestInit, callOptions?: BridgeCallOptions): Promise<ProxyResponse> {
      if (!granted.some(name => name.startsWith("net:"))) {
        throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有网络访问能力");
      }
      return send<ProxyResponse>("net.fetch", { url, ...init }, callOptions);
    },
    async download(url: string, init?: PluginNetDownloadInit, callOptions?: BridgeCallOptions): Promise<PluginNetDownloadResult> {
      if (!granted.some(name => name.startsWith("net:")) || !granted.includes("storage:blob")) {
        throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件需要网络访问与 storage:blob 能力");
      }
      return send<PluginNetDownloadResult>("net.download", { url, ...init }, callOptions);
    },
  };
}
