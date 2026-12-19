import { verifyClaimSubset } from "./claims.js";
import { CATEGORY_LABEL_MAP } from "./command-classify.js";
import { formatDateTime, formatFullDateTime, formatDuration, truncateLine, truncateOutput } from "./format.js";
import { commandUsesWindowsNative, isWindowsAbsolutePath } from "./shell-parser.js";

export function computeLedgerStats(commands, claims) {
  let passed = 0;
  let failed = 0;
  let unknown = 0;
  let running = 0;
  let verificationCommands = 0;

  for (const cmd of commands) {
    if (cmd.isVerification) verificationCommands += 1;
    if (cmd.verdict === "passed") passed += 1;
    else if (cmd.verdict === "failed") failed += 1;
    else if (cmd.verdict === "running") running += 1;
    else unknown += 1;
  }

  let confirmedClaims = 0;
  let contradictedClaims = 0;
  let claimOnlyClaims = 0;

  for (const cl of claims) {
    if (cl.status === "confirmed") confirmedClaims += 1;
    else if (cl.status === "contradicted") contradictedClaims += 1;
    else claimOnlyClaims += 1;
  }

  return {
    totalCommands: commands.length,
    verificationCommands,
    passed,
    failed,
    unknown,
    running,
    totalClaims: claims.length,
    confirmedClaims,
    contradictedClaims,
    claimOnlyClaims,
    unverifiedOrContradictedClaims: contradictedClaims + claimOnlyClaims,
  };
}

function escapeMdCell(value) {
  return String(value ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
}

function wrapInlineCode(text) {
  const clean = String(text ?? "").replace(/\r?\n/g, " ; ").trim();
  if (!clean) return "`-`";
  if (!clean.includes("`")) return `\`${clean}\``;
  return `\`\` ${clean} \`\``;
}

export function formatExitLabel(cmd) {
  if (cmd.exitReason) return `退出码归属存疑：${cmd.exitReason}${cmd.exitCode != null ? `（外层 exit ${cmd.exitCode}）` : ""}`;
  if (cmd.exitCode != null) return `exit ${cmd.exitCode}${cmd.inferred ? "（基于日志推断）" : ""}`;
  if (cmd.verdict === "passed") return "通过（状态完成）";
  if (cmd.verdict === "failed") return cmd.inferred ? "失败（基于日志推断）" : "失败（工具回执）";
  if (cmd.verdict === "running") return "运行中";
  return "结果未明确";
}

export function formatVerdictBadgeText(cmd) {
  if (cmd.verdict === "unknown" && cmd.exitReason) return "退出码归属存疑";
  if (cmd.inferred && cmd.exitSource === "output") return `${cmd.verdict === "failed" ? "失败" : "结果存疑"} · 基于日志推断`;
  if (cmd.verdict === "passed") {
    return cmd.exitCode === 0 ? "通过 · exit 0" : "通过 · 状态完成";
  }
  if (cmd.verdict === "failed") {
    return cmd.exitCode !== null ? `失败 · exit ${cmd.exitCode}` : "失败";
  }
  if (cmd.verdict === "running") return "运行中";
  return "结果未明确";
}

function formatCategoryBadges(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return "其他命令";
  return categories.map(c => CATEGORY_LABEL_MAP[c] || c).join(" / ");
}

export function buildExportReport({
  ledger,
  selectedCommandIds,
  selectedClaimIds,
  includeClaimAudit = true,
  includeFailureOutput = true,
  hasMoreHistory = false,
  exportedAt = Date.now(),
}) {
  if (!ledger) return { markdown: "", commands: [], claims: [], stats: computeLedgerStats([], []) };
  const cmdIdSet = selectedCommandIds instanceof Set
    ? selectedCommandIds
    : new Set(ledger.commands.map(c => c.id));
  const claimIdSet = selectedClaimIds instanceof Set
    ? selectedClaimIds
    : new Set(ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id));
  const selectedCmds = ledger.commands.filter(c => cmdIdSet.has(c.id));
  const selectedClaims = includeClaimAudit ? ledger.claims.filter(c => claimIdSet.has(c.id)) : [];
  const auditedClaims = selectedCmds.length === ledger.commands.length ? selectedClaims
    : verifyClaimSubset(selectedClaims, selectedCmds, ledger.editSeqs || [], ledger.session.cwd);
  const stats = computeLedgerStats(selectedCmds, auditedClaims);
  const contradicted = auditedClaims.filter(c => c.status === "contradicted");
  const claimOnly = auditedClaims.filter(c => c.status === "claim_only");
  const failedSelected = selectedCmds.filter(c => c.verdict === "failed");
  const unknownSelected = selectedCmds.filter(c => c.verdict === "unknown" || c.verdict === "running");

  const lines = [];
  lines.push(`## 实测核对报告：${ledger.session.title || ledger.session.id || "当前会话"}`);
  lines.push("");
  lines.push(`- **会话 ID**：\`${ledger.session.id || "--"}\``);
  if (ledger.session.cwd) {
    lines.push(`- **工作目录**：\`${ledger.session.cwd}\``);
  }
  lines.push(`- **导出时间**：${formatFullDateTime(exportedAt)}`);
  lines.push(`- 导出范围：已选 ${stats.totalCommands} / 共 ${ledger.commands.length} 条命令`);
  lines.push(`- **命令结果**：通过 ${stats.passed} / 失败 ${stats.failed} / 结果未明 ${stats.unknown} / 运行中 ${stats.running}`);
  if (includeClaimAudit) {
    lines.push(`- **声明核对**：已选 ${stats.totalClaims} 条，证据支持 ${stats.confirmedClaims} / 存在矛盾 ${stats.contradictedClaims} / 证据不足 ${stats.claimOnlyClaims}`);
  }
  if (hasMoreHistory) {
    lines.push("- **范围说明**：当前仅覆盖已加载的近期会话记录，尚有更早历史未载入。");
  }
  lines.push("");

  lines.push("### 真实执行命令与退出码");
  lines.push("");
  if (selectedCmds.length === 0) {
    lines.push("> 未勾选任何真实命令记录。");
  } else {
    lines.push("| 状态 | 类型 | 退出码 | 命令 | 耗时 / 时间 |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const cmd of selectedCmds) {
      const statusText =
        cmd.verdict === "passed"
          ? "PASS"
          : (cmd.verdict === "failed" ? "FAIL" : (cmd.verdict === "running" ? "RUNNING" : "UNKNOWN"));
      const catText = escapeMdCell([formatCategoryBadges(cmd.categories), cmd.targets?.length ? `Make ${cmd.targets.join("、")}` : "", cmd.scope === "targeted" ? `定向：${cmd.scopeTargets.join("、")}` : ""].filter(Boolean).join(" · "));
      const exitText = escapeMdCell([formatExitLabel(cmd), cmd.outputWarning ? "输出含告警词" : ""].filter(Boolean).join(" · "));
      const cmdCell = escapeMdCell(wrapInlineCode(truncateLine(cmd.command, 220)));
      const timeParts = [];
      const dur = formatDuration(cmd.durationMs);
      if (dur) timeParts.push(dur);
      const ts = formatDateTime(cmd.at);
      if (ts !== "--") timeParts.push(ts);
      const timeCell = escapeMdCell(timeParts.join(" · ") || "--");
      lines.push(`| ${statusText} | ${catText} | ${exitText} | ${cmdCell} | ${timeCell} |`);
    }
  }

  if (includeFailureOutput && failedSelected.length > 0) {
    lines.push("");
    lines.push("### 失败命令输出摘录");
    lines.push("");
    for (const cmd of failedSelected) {
      const snippet = truncateOutput(cmd.outputPreview || "(无输出)", 800).text.trim();
      lines.push(`- ${wrapInlineCode(truncateLine(cmd.command, 140))}（${formatExitLabel(cmd)}）`);
      if (snippet) {
        lines.push("```text");
        lines.push(snippet.replace(/```/g, "'''"));
        lines.push("```");
      }
    }
  }

  const hasRisks = contradicted.length > 0 || claimOnly.length > 0 || failedSelected.length > 0 || unknownSelected.length > 0;
  if (includeClaimAudit && (hasRisks || selectedClaims.length > 0)) {
    lines.push("");
    lines.push("### 模型自述对照与风险提醒");
    lines.push("");
    if (contradicted.length > 0) {
      lines.push("#### 存在矛盾");
      for (const cl of contradicted) {
        lines.push(`- **[存在矛盾]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
    if (claimOnly.length > 0) {
      lines.push("#### 证据不足");
      for (const cl of claimOnly) {
        lines.push(`- **[证据不足]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
    if (unknownSelected.length > 0) {
      lines.push("#### 退出码未知项");
      for (const cmd of unknownSelected) {
        lines.push(`- **[未知]** ${wrapInlineCode(truncateLine(cmd.command, 140))}（${formatExitLabel(cmd)}，建议复核完整终端输出）`);
      }
      lines.push("");
    }
    const confirmedSelected = auditedClaims.filter(c => c.status === "confirmed");
    if (confirmedSelected.length > 0) {
      lines.push("#### 证据支持");
      for (const cl of confirmedSelected) {
        lines.push(`- **[证据支持]** 「${escapeMdCell(cl.text)}」—— ${cl.reason}`);
      }
      lines.push("");
    }
  }

  return { markdown: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n", commands: selectedCmds, claims: auditedClaims, stats };
}

export function buildVerificationMarkdown(options) {
  return buildExportReport(options).markdown;
}

function buildWindowsCommandReview(selected, totalCommands, sessionCwd) {
  const stats = computeLedgerStats(selected, []);
  const lines = [
    "实测核对 · 已选命令纯文本复核",
    `导出范围：已选 ${stats.totalCommands} / 共 ${totalCommands} 条命令`,
    `命令结果：通过 ${stats.passed} / 失败 ${stats.failed} / 结果未明 ${stats.unknown} / 运行中 ${stats.running}`,
    "重要提示：所选记录含原生 Windows 命令或 Windows 工作路径，此文件仅用于人工复核。",
    "不会生成可执行 .sh 脚本，也不会自动运行任何命令。",
  ];
  if (sessionCwd) lines.push(`会话工作目录：${String(sessionCwd).split(/[\r\n]/, 1)[0]}`);
  lines.push("请在对应 Windows 环境中核对工作目录与命令后手工处理。", "");
  selected.forEach((command, index) => {
    lines.push(`[${index + 1}] ${CATEGORY_LABEL_MAP[command.category] || "命令"} · ${formatExitLabel(command)}`);
    if (command.cwd) lines.push(`原工作目录：${String(command.cwd).split(/[\r\n]/, 1)[0]}`);
    lines.push("原命令：", String(command.command || "").trim(), "");
  });
  return lines.join("\n").trimEnd() + "\n";
}

function buildPosixCommandsScript(selected, totalCommands) {
  const stats = computeLedgerStats(selected, []);
  const lines = [
    "# 实测核对 · 已选命令汇总",
    `# 导出范围：已选 ${stats.totalCommands} / 共 ${totalCommands} 条命令`,
    `# 命令结果：通过 ${stats.passed} / 失败 ${stats.failed} / 结果未明 ${stats.unknown} / 运行中 ${stats.running}`,
    "# 仅汇总历史命令，不代表可在其他目录或环境中成功执行。",
    "# 请核对工作目录、失败项和运行中项后，再逐条选择执行。",
    "",
  ];
  selected.forEach((command, index) => {
    lines.push(`# ${index + 1} · ${CATEGORY_LABEL_MAP[command.category] || "命令"} · ${formatExitLabel(command)}`);
    if (command.cwd) lines.push(`# 原工作目录：${String(command.cwd).split(/[\r\n]/, 1)[0]}`);
    lines.push(String(command.command || "").trim(), "");
  });
  return lines.join("\n").trimEnd() + "\n";
}

export function buildSelectedCommandsExport(commands, selectedCommandIds, { sessionCwd = "" } = {}) {
  const allCommands = Array.isArray(commands) ? commands : [];
  const ids = selectedCommandIds instanceof Set ? selectedCommandIds : new Set(selectedCommandIds || []);
  const selected = allCommands.filter(command => ids.has(command.id) && String(command.command || "").trim());
  if (selected.length === 0) {
    return { content: "", extension: "sh", kind: "posix-shell", windowsNative: false, commands: [] };
  }
  const windowsNative = isWindowsAbsolutePath(sessionCwd)
    || selected.some(command => commandUsesWindowsNative(command.command, { cwd: command.cwd || sessionCwd }));
  if (windowsNative) {
    return {
      content: buildWindowsCommandReview(selected, allCommands.length, sessionCwd),
      extension: "txt",
      kind: "windows-text-review",
      windowsNative: true,
      commands: selected,
    };
  }
  return {
    content: buildPosixCommandsScript(selected, allCommands.length),
    extension: "sh",
    kind: "posix-shell",
    windowsNative: false,
    commands: selected,
  };
}

export function buildSelectedCommandsScript(commands, selectedCommandIds, options) {
  return buildSelectedCommandsExport(commands, selectedCommandIds, options).content;
}

