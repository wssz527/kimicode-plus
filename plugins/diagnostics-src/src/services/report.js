import { DEMOTED_ERROR_CODE, displayableErrorCode } from "../model/errors.js";
import { formatDateTime, formatLatency, probeStorageKey, truncate, safeRedactText } from "../model/normalize.js";

export function buildDiagnosticsMarkdown(snapshot, redactor) {
  const lines = [];
  const nowStr = new Date().toLocaleString("zh-CN", { hour12: false });
  const sessionTitle = redactor.text(snapshot.session?.title || "未命名会话");
  const sessionId = redactor.text(snapshot.session?.id || "--");
  const cwd = redactor.text(snapshot.cwd || "（未指定工作目录 / 全局配置）");

  lines.push("# KimiCode+ MCP 诊断与失败归因报告");
  lines.push("");
  lines.push(`- 生成时间：${nowStr}`);
  lines.push(`- 诊断会话：${sessionTitle} (\`${sessionId}\`)`);
  lines.push(`- 工作目录：\`${cwd}\``);
  lines.push("");

  // Section 1: MCP Servers
  lines.push("## 1. MCP 服务状态与连通探测");
  lines.push("");
  if (!snapshot.mcpServers || snapshot.mcpServers.length === 0) {
    lines.push("当前工作目录未发现已配置的 MCP 服务。");
  } else {
    lines.push("| 服务名称 | 传输方式 | 状态 | 工具数 | 配置来源 | 最近探测 | 备注/错误 |");
    lines.push("| --- | --- | --- | ---: | --- | --- | --- |");
    for (const srv of snapshot.mcpServers) {
      const probe = snapshot.probes?.get(probeStorageKey(snapshot.cwd, srv.name)) || null;
      const toolStr = srv.toolCount !== null && srv.toolCount !== undefined
        ? String(srv.toolCount)
        : (probe?.toolCount !== null && probe?.toolCount !== undefined ? String(probe.toolCount) : "--");
      const probeStr = probe
        ? `${probe.status === "timeout" ? "超时" : probe.ok ? "通过" : "失败"} (${formatLatency(probe.latencyMs)})`
        : "未探测";
      const errText = truncate(safeRedactText(redactor, probe && !probe.ok ? probe.error : srv.lastError), 90) || "-";
      lines.push(
        `| \`${safeRedactText(redactor, srv.name)}\` | ${srv.transport} | ${srv.status} | ${toolStr} | ${safeRedactText(redactor, srv.sourceLabel)} | ${probeStr} | ${errText.replace(/\|/g, "\\|")} |`,
      );
    }
  }
  lines.push("");

  // Section 2: Tool inventory summary
  const tools = snapshot.tools || [];
  const builtinCount = tools.filter(t => t.sourceKind === "builtin").length;
  const mcpToolCount = tools.length - builtinCount;
  lines.push("## 2. 当前会话工具清单摘要");
  lines.push("");
  lines.push(`- 工具总数：${tools.length}（内置：${builtinCount}，MCP：${mcpToolCount}）`);
  lines.push("");

  // Section 3: Root-Cause Clusters
  lines.push("## 3. 工具失败根因归并");
  lines.push("");
  const clusters = snapshot.clusters || [];
  if (clusters.length === 0) {
    lines.push("当前会话未发现工具失败或回合错误。");
  } else {
    const totalRaw = clusters.reduce((acc, c) => acc + 1 + c.retries.length, 0);
    lines.push(`共提取 ${totalRaw} 次失败记录，自动归并为 ${clusters.length} 个独立根因簇：`);
    lines.push("");
    clusters.forEach((cluster, idx) => {
      const rc = cluster.rootCause;
      const codeBits = [];
      if (rc.errorCode) codeBits.push(`code: ${displayableErrorCode(redactor.text(rc.errorCode)) || DEMOTED_ERROR_CODE}`);
      if (rc.exitCode !== null && rc.exitCode !== undefined) codeBits.push(`exit: ${rc.exitCode}`);
      const codeStr = codeBits.length > 0 ? ` (${codeBits.join(", ")})` : "";
      lines.push(`### 根因 #${idx + 1}：[${cluster.classification.label}] ${redactor.text(rc.toolName)}${codeStr}`);
      lines.push(`- 发生轮次：${rc.roundLabel}${rc.at ? ` · ${formatDateTime(rc.at)}` : ""}`);
      if (cluster.parallel) lines.push("- 与同一父调用下的其他工具并行失败");
      lines.push(`- 首个报错：\`${redactor.text(rc.firstLine).replace(/`/g, "'")}\``);
      lines.push(`- 排查建议：${safeRedactText(redactor, cluster.classification.advice)}`);
      if (cluster.retries.length > 0) {
        lines.push(`- 折叠重试：+${cluster.retries.length} 次后续重试（其中原样重试 ${cluster.identicalRetryCount} 次）`);
        cluster.retries.slice(0, 8).forEach(item => {
          const diffSummary = item.diff.empty
            ? "无入参"
            : (item.diff.identical
              ? "参数与首次一致"
              : item.diff.changes.slice(0, 3).map(c => redactor.text(c.text)).join("; "));
          lines.push(`  - 重试 #${item.attemptNumber}（${item.event.roundLabel} · ${item.mergeReason}）：${diffSummary} — \`${truncate(redactor.text(item.event.firstLine), 100).replace(/`/g, "'")}\``);
        });
        if (cluster.retries.length > 8) {
          lines.push(`  - …其余 ${cluster.retries.length - 8} 次重试已省略`);
        }
      }
      lines.push("");
    });
  }

  return safeRedactText(redactor, lines.join("\n"));
}
