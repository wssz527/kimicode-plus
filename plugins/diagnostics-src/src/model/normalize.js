function isMcpServerDisabled(raw) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const cfg = obj.config && typeof obj.config === "object" ? obj.config : {};
  if (typeof cfg.enabled === "boolean") return !cfg.enabled;
  if (typeof obj.enabled === "boolean") return !obj.enabled;
  if (typeof cfg.disabled === "boolean") return cfg.disabled;
  if (typeof obj.disabled === "boolean") return obj.disabled;
  return false;
}
const SOURCE_LABELS = Object.freeze({
  project: "项目配置",
  workspace: "工作区配置",
  global: "全局配置",
  user: "用户配置",
  builtin: "内置",
  plugin: "插件提供",
  local: "本地配置",
});
export function stripAnsi(text) {
  return String(text ?? "").replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

export function truncate(text, maxLen = 180) {
  const clean = stripAnsi(text).replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function firstNonEmptyLine(text, maxLen = 180) {
  const raw = stripAnsi(text);
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed) {
      return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
    }
  }
  return "";
}

export function finiteNumber(...candidates) {
  for (const item of candidates) {
    if (typeof item === "number" && Number.isFinite(item)) return item;
    if (typeof item === "string" && item.trim() !== "") {
      const n = Number(item.trim());
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

export function stringFromField(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") {
    for (const key of ["message", "error", "stderr", "detail", "reason", "output", "text"]) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
      if (candidate && typeof candidate === "object" && typeof candidate.message === "string" && candidate.message.trim()) {
        return candidate.message.trim();
      }
    }
    try {
      const serialized = JSON.stringify(value);
      return serialized === "{}" || serialized === "[]" ? "" : serialized;
    } catch {
      return "";
    }
  }
  return "";
}

export function prettyValue(value, maxLen = 4000) {
  if (value === undefined || value === null) return "";
  let text = "";
  if (typeof value === "string") {
    text = stripAnsi(value);
  } else {
    try {
      text = JSON.stringify(value, null, 2);
    } catch {
      text = String(value);
    }
  }
  if (text.length > maxLen) {
    return `${text.slice(0, maxLen)}\n…（已截断，共 ${text.length} 字符）`;
  }
  return text;
}

export function parseTimestampMs(value) {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return 0;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
  }
  return 0;
}

export function formatClock(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatDateTime(ts) {
  const ms = parseTimestampMs(ts);
  if (!ms) return "--";
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatLatency(ms) {
  const n = finiteNumber(ms);
  if (n === null || n < 0) return "--";
  if (n >= 1000) return `${(n / 1000).toFixed(2)} s`;
  return `${Math.round(n)} ms`;
}

export function errorMessage(err) {
  if (!err) return "未知错误";
  if (typeof err === "string") return err.trim() || "未知错误";
  if (typeof err.message === "string" && err.message.trim()) return err.message.trim();
  return String(err);
}

export function isCoreDisconnectedError(err) {
  if (!err) return false;
  const code = String(err.code || "").toUpperCase();
  const status = Number(err.status || 0);
  const msg = errorMessage(err).toLowerCase();
  if (status === 502 || status === 503 || status === 504) return true;
  if (code.includes("UNAVAILABLE") || code.includes("OFFLINE") || code.includes("DISCONNECTED")) return true;
  return (
    msg.includes("econnrefused")
    || msg.includes("failed to fetch")
    || msg.includes("networkerror")
    || msg.includes("核心未连接")
    || msg.includes("未连接到")
    || msg.includes("尚未启动")
    || msg.includes("kap") && (msg.includes("未连接") || msg.includes("connect") || msg.includes("refused"))
  );
}

export function normalizeStatusToken(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function probeStorageKey(cwd, name) {
  return `${String(cwd || "").trim() || "__global__"}::${String(name || "").trim()}`;
}

function formatSourceLabel(rawSource) {
  const text = String(rawSource || "").trim();
  if (!text) return "未知来源";
  const lower = text.toLowerCase();
  if (SOURCE_LABELS[lower]) return SOURCE_LABELS[lower];
  return text;
}
export function normalizeToolItem(raw, knownServers = []) {
  const obj = raw && typeof raw === "object" ? raw : { name: String(raw || "") };
  const name = String(obj.name || obj.toolName || obj.tool_name || obj.id || "").trim();
  if (!name) return null;

  const description = String(obj.description || obj.summary || obj.title || "").trim();
  const active = obj.active !== false && obj.enabled !== false && obj.disabled !== true;
  const rawSource = String(obj.source || obj.origin || obj.kind || obj.type || "").trim();
  const lowerSource = rawSource.toLowerCase();
  let serverName = String(
    obj.server
    || obj.serverName
    || obj.server_name
    || obj.mcpServer
    || obj.mcp_server
    || "",
  ).trim();

  let sourceKind = "builtin";
  if (serverName) {
    sourceKind = "mcp";
  } else if (lowerSource.startsWith("mcp:")) {
    sourceKind = "mcp";
    serverName = rawSource.slice(4).trim();
  } else if (lowerSource.startsWith("mcp/")) {
    sourceKind = "mcp";
    serverName = rawSource.slice(4).trim();
  } else if (lowerSource.includes("mcp")) {
    sourceKind = "mcp";
  }

  if (!serverName) {
    const doubleUnder = /^mcp__([^_][^]*?)__(.+)$/.exec(name);
    if (doubleUnder) {
      sourceKind = "mcp";
      serverName = doubleUnder[1].trim();
    } else {
      serverName = serverMatcher(knownServers)(name);
      if (serverName) sourceKind = "mcp";
      if (!serverName && sourceKind === "mcp") {
        const colonIdx = name.indexOf(":");
        const slashIdx = name.indexOf("/");
        if (colonIdx > 0) serverName = name.slice(0, colonIdx).trim();
        else if (slashIdx > 0) serverName = name.slice(0, slashIdx).trim();
      }
    }
  }

  return {
    name,
    description,
    active,
    sourceKind,
    serverName: sourceKind === "mcp" ? (serverName || "未分组 MCP") : "",
    rawSource: rawSource || (sourceKind === "mcp" ? "mcp" : "builtin"),
  };
}

export function normalizeMcpServer(raw, toolsByServer = new Map(), redactor) {
  const obj = raw && typeof raw === "object" ? raw : {};
  const name = String(obj.name || obj.id || obj.serverName || obj.server_name || "").trim();
  if (!name) return null;

  const cfg = obj.config && typeof obj.config === "object" ? obj.config : obj;
  const rawTransport = normalizeStatusToken(
    obj.transport
    || cfg.transport
    || obj.protocol
    || cfg.protocol
    || obj.type
    || cfg.type
    || "",
  );

  let transport = "unknown";
  if (rawTransport === "stdio" || rawTransport === "command" || rawTransport === "process") {
    transport = "stdio";
  } else if (rawTransport === "sse") {
    transport = "sse";
  } else if (rawTransport === "http" || rawTransport === "streamable_http" || rawTransport === "streamable-http" || rawTransport === "https") {
    transport = rawTransport.includes("streamable") ? "streamable-http" : "http";
  } else if (rawTransport) {
    transport = rawTransport;
  } else if (cfg.command || obj.command) {
    transport = "stdio";
  } else if (cfg.url || obj.url || cfg.endpoint || obj.endpoint) {
    const urlText = String(cfg.url || obj.url || cfg.endpoint || obj.endpoint).toLowerCase();
    transport = urlText.includes("/sse") || urlText.endsWith("sse") ? "sse" : "http";
  }

  const rawStatus = normalizeStatusToken(obj.status || obj.state || obj.connectionState || obj.connection_state || "");
  const explicitErr = stringFromField(
    obj.error || obj.lastError || obj.last_error || obj.errorMessage || obj.error_message || "",
  );

  let status = "unknown";
  if (isMcpServerDisabled(obj)) {
    status = "disabled";
  } else if (
    rawStatus === "error"
    || rawStatus === "failed"
    || rawStatus === "unhealthy"
    || rawStatus === "crashed"
    || rawStatus === "timeout"
    || rawStatus === "timed_out"
    || rawStatus === "disconnected"
    || obj.connected === false && explicitErr
  ) {
    status = "error";
  } else if (
    obj.connected === true
    || rawStatus === "connected"
    || rawStatus === "ready"
    || rawStatus === "running"
    || rawStatus === "online"
    || rawStatus === "healthy"
    || rawStatus === "ok"
    || rawStatus === "active"
  ) {
    status = "connected";
  } else if (explicitErr) {
    status = "error";
  }

  let toolCount = finiteNumber(
    obj.toolCount,
    obj.tool_count,
    obj.toolsCount,
    obj.tools_count,
    Array.isArray(obj.tools) ? obj.tools.length : null,
  );
  if (toolCount === null && toolsByServer && typeof toolsByServer.get === "function") {
    const matched = toolsByServer.get(name);
    if (Array.isArray(matched) && matched.length > 0) {
      toolCount = matched.length;
    }
  }

  const source = String(
    obj.source
    || obj.scope
    || obj.origin
    || obj.configSource
    || obj.config_source
    || obj.configPath
    || obj.config_path
    || obj.file
    || "",
  ).trim();

  const command = String(cfg.command || obj.command || "").trim();
  const args = Array.isArray(cfg.args || obj.args) ? (cfg.args || obj.args).map(String) : [];
  const urlStr = String(cfg.url || obj.url || cfg.endpoint || obj.endpoint || "").trim();
  const endpoint = urlStr || (command ? [command, ...args].join(" ").trim() : "");
  const env = cfg.env || obj.env || null;
  const headers = cfg.headers || obj.headers || null;

  return {
    name,
    transport,
    status,
    rawStatus,
    enabled: !isMcpServerDisabled(obj),
    toolCount,
    source,
    sourceLabel: safeRedactText(redactor, formatSourceLabel(source)),
    lastError: safeRedactText(redactor, explicitErr),
    endpoint: safeRedactText(redactor, endpoint),
    env,
    headers,
  };
}

export function normalizeProbeResult(name, cwd, rawResult, elapsedMs, err = null, redactor) {
  const obj = rawResult && typeof rawResult === "object" ? rawResult : { output: rawResult };
  const statusToken = normalizeStatusToken(obj.status || obj.state);
  const rawError = obj.error || obj.stderr || obj.errorMessage || obj.error_message || "";
  const failed = Boolean(err) || obj.success === false || obj.ok === false || obj.connected === false
    || ["error", "failed", "timeout", "timed_out"].includes(statusToken)
    || Boolean(rawError) && obj.success !== true && obj.ok !== true;
  const status = ["timeout", "timed_out"].includes(statusToken) ? "timeout" : failed ? "failed" : "passed";
  const rawOutput = obj.output || obj.message || obj.detail || "";
  const clean = value => typeof value === "object" && value !== null && redactor
    ? safeRedactText(redactor, stringFromField(redactor.value(value)))
    : safeRedactText(redactor, stringFromField(value));
  return {
    name,
    cwd: String(cwd || ""),
    ok: status === "passed",
    status,
    latencyMs: finiteNumber(obj.latencyMs, obj.latency_ms, obj.durationMs, obj.duration_ms, obj.elapsedMs, obj.elapsed_ms)
      ?? Math.max(1, Math.round(elapsedMs || 0)),
    toolCount: finiteNumber(obj.toolCount, obj.tool_count, obj.toolsCount, obj.tools_count, Array.isArray(obj.tools) ? obj.tools.length : null),
    output: status === "passed" ? clean(rawOutput) : "",
    error: failed ? clean(err ? errorMessage(err) : rawError || rawOutput) || "连通测试返回失败" : "",
    probedAt: Date.now(),
  };
}

export function safeRedactText(redactor, value) {
  const text = stripAnsi(value);
  if (!redactor) return text;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try { return JSON.stringify(redactor.value(JSON.parse(trimmed))); } catch {}
  }
  const clean = redactor.text(text);
  if (clean === text) return clean;
  // A host-masked assignment can carry diagnostic text after its marker.
  // Recheck both sides before retaining that text.
  return text.split(/(\[REDACTED:SECRET_ASSIGNMENT\])/g)
    .map((part, index) => index % 2 ? part : redactor.text(part)).join("");
}

export function createServerMatcher(servers = []) {
  const names = [...new Set(servers.map(item => typeof item === "string" ? item : item?.name).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  return toolName => {
    const name = String(toolName || "").trim();
    const encoded = /^mcp__([^_][^]*?)__(.+)$/.exec(name);
    if (encoded) return encoded[1].trim();
    return names.find(server => [":", "/", ".", "__"].some(separator => name.startsWith(`${server}${separator}`))
      || name.startsWith(`mcp_${server}_`)) || "";
  };
}

export function serverMatcher(knownServers) {
  return typeof knownServers === "function" ? knownServers : createServerMatcher(knownServers);
}
