import { renderTemplatePrompt } from "./templates.js";
import { truncateUtf8Bytes } from "./text.js";

export const MAX_PROMPT_BYTES = 180_000;
export const SOURCE_TRUNCATION = "\n[已按 UTF-8 字节截断，完整内容请打开源会话查看]";
const MISSING = "未提及 / 待核对";
const FIELD_LABELS = {
  goal: "任务目标",
  conclusions: "已定结论",
  files: "涉及文件 / 定位",
  verification: "验证命令与结果",
  risks: "未决问题与风险",
  source: "来源会话与回合",
  truncation: "截断说明",
};

const SECTION_NAMES = {
  conclusions: /结论|方案|做了什么|改动概述|摘要|summary|findings?|conclusions?|decisions?/i,
  files: /文件|定位|改动位置|files?|paths?|locations?/i,
  verification: /验证|测试|检查|验收|verification|tests?|checks?|validation/i,
  risks: /风险|待办|未决|遗留|限制|risks?|open issues?|limitations?|follow.up/i,
};
const PATH_SEGMENT = String.raw`[\p{L}\p{N}_.@+\-]+(?:[ \t]+[\p{L}\p{N}_.@+\-]+)*`;
const PATH_BOUNDARY = String.raw`(?:^|[\s\x60[(（])`;
const WINDOWS_PATH = new RegExp(String.raw`${PATH_BOUNDARY}(?:[a-z]:[\\/]${PATH_SEGMENT}|\\\\[^\\/\s]+[\\/][^\\/\s]+)`, "iu");
const RELATIVE_PATH = /(?:^|[\s\x60[(（])(?:[\w.@+-]+[\\/])+[\w.@+\-]+(?:[:#]\w+)?/i;
const UNICODE_PATH = new RegExp(String.raw`${PATH_BOUNDARY}(?:\.{1,2}[\\/](?:${PATH_SEGMENT}[\\/])*${PATH_SEGMENT}(?:[:#]\w+)?|(?:${PATH_SEGMENT}\\)+${PATH_SEGMENT}(?:[:#]\w+)?|(?:${PATH_SEGMENT}[\\/])+${PATH_SEGMENT}\.[a-z0-9]{1,12}(?:[:#]\w+)?)`, "iu");
const BACKTICK_PATH = /`[^`\n]+\.[a-z0-9]{1,12}(?::\d+)?`/i;
const CHECK_COMMAND = /\b(?:go\s+(?:test|vet|build)|(?:npm|pnpm|yarn)\s+(?:test|run|build)|(?:node\s+--test)|pytest|cargo\s+test|make\s+(?:test|check)|tsc\b)|\b(?:passed|failed|passing|failures?)\b|测试通过|检查通过|全部通过|用例失败/i;
const RISK = /(?:风险|仍需|待核对|未解决|未验证|未运行|遗留|阻塞|仍待|待处理|尚未|needs review|not tested|remaining risk)/i;

function hasFilePath(text) {
  return WINDOWS_PATH.test(text) || RELATIVE_PATH.test(text) || UNICODE_PATH.test(text) || BACKTICK_PATH.test(text);
}

export function buildHandoffPackage({ goal = "", outputText = "", sessionId = "", turnId = "", attribution = "", truncated = false, tools = [] } = {}) {
  const evidence = { conclusions: [], files: [], verification: [], risks: [] };
  let section = "";
  let code = false;
  let declaredVerified = false;
  if (attribution === "fallback_last_assistant") {
    evidence.risks.push("助手文本的回合归属待核对，请打开源会话确认后再引用。");
  } else {
    for (const raw of String(outputText).split(/\r?\n/)) {
      if (/^\s*(?:```|~~~)/.test(raw)) { code = !code; continue; }
      const text = raw.trim().replace(/^\s*(?:[-*+] |\d+[.)]\s+)/, "").trim();
      if (!text || /^\[.*截断.*\]$/.test(text)) continue;
      const heading = !code && (/^#{1,6}\s+(.+)$/.exec(text) || /^(?:\*\*)?([^：:]{1,36}?)(?:\*\*)?[：:](?:\*\*)?\s*(.*)$/.exec(text) || /^\*\*(.{1,36})\*\*$/.exec(text));
      if (heading) {
        const matched = Object.entries(SECTION_NAMES).find(([, pattern]) => pattern.test(heading[1]))?.[0];
        if (matched || text.startsWith("#")) section = matched || "";
        if (matched && heading[2]) evidence[section].push(heading[2]);
        if (matched || text.startsWith("#")) continue;
      }
      if (code && section !== "verification") continue;
      if (section) evidence[section].push(text);
      const hasPath = hasFilePath(text);
      if (hasPath && section !== "files") evidence.files.push(text);
      if (CHECK_COMMAND.test(text)) {
        declaredVerified ||= /通过|失败|未运行|未执行|成功|\b(?:passed|failed|success|ok)\b/i.test(text);
        if (section !== "verification") evidence.verification.push(text);
      }
      if (RISK.test(text) && section !== "risks") evidence.risks.push(text);
      if (!section && !code && !hasPath && !CHECK_COMMAND.test(text) && !RISK.test(text) && evidence.conclusions.length < 2) evidence.conclusions.push(text);
    }
  }
  const seenCommands = new Set();
  for (const call of tools) {
    if (!/^(?:bash|shell|exec_command|run_command|terminal)$/i.test(call?.name || "")) continue;
    const command = typeof call.input === "string" ? call.input : call.input?.command || call.input?.cmd || "";
    if (!command || !CHECK_COMMAND.test(String(command)) || seenCommands.has(command)) continue;
    seenCommands.add(command);
    const status = String(call.status || "").toLowerCase();
    const output = call.output;
    const exitCode = output && typeof output === "object" ? output.exitCode ?? output.exit_code : undefined;
    const reported = Number.isInteger(exitCode) ? `退出码 ${exitCode}` : /^(?:failed|error|aborted|cancelled|denied)$/.test(status)
      ? `工具回执：${status}` : /^(?:completed|succeeded|success)$/.test(status) ? "工具调用已结束，未报告命令退出码" : "执行结果待核对";
    evidence.verification.push(`${String(command).trim()} · ${reported}`);
    if (Number.isInteger(exitCode) || /^(?:failed|error|aborted)$/.test(status)) declaredVerified = true;
    if (seenCommands.size >= 5) break;
  }
  let shortened = false;
  const fields = Object.fromEntries(Object.entries(evidence).map(([key, items]) => {
    const unique = [...new Set(items)];
    const bounded = unique.slice(0, 5).map(line => truncateUtf8Bytes(line, 550));
    shortened ||= unique.length > bounded.length || bounded.some((line, i) => line !== unique[i]);
    if (key === "verification" && bounded.length && !declaredVerified && !bounded.some(line => /通过|失败|未运行|未执行|成功|\b(?:passed|failed|success|ok)\b/i.test(line))) {
      bounded.push("执行结果未提及 / 待核对");
    }
    return [key, bounded.join("\n") || MISSING];
  }));
  const originalGoal = String(goal || "").trim();
  const trimmedGoal = truncateUtf8Bytes(originalGoal, 900);
  const truncation = [truncated ? "宿主返回的原始产出已截断，请打开源会话查看。" : "宿主未标记原始产出截断。"];
  if (shortened || trimmedGoal !== originalGoal) truncation.push("交接包节选了原文，请以源会话为准。");
  return {
    goal: trimmedGoal || MISSING,
    ...fields,
    source: `会话 ${sessionId || "待核对"} · 回合 ${turnId || "待核对"}`,
    truncation: truncation.join(" "),
  };
}

export function formatHandoffPackage(handoff) {
  if (!handoff) return "";
  return Object.entries(FIELD_LABELS).map(([key, label]) => `【${label}】\n${handoff[key] || MISSING}`).join("\n\n");
}

export function resolvePrevCompletedRefs(run, stageIndex) {
  for (let i = Math.min(stageIndex, run.stages.length) - 1; i >= 0; i -= 1) {
    const stage = run.stages[i];
    if (stage.status !== "completed" || stage.hasError || stage.deliveryUncertain) continue;
    const original = stage.runtimeOutput || stage.outputSummary || "";
    const handoff = stage.handoffPackage || buildHandoffPackage({ goal: run.goal, outputText: original, sessionId: stage.sessionId, turnId: stage.trackedTurnId });
    return { prevSessionId: stage.sessionId || "", prevOutput: original, stageIndex: i, handoff, original };
  }
  return { prevSessionId: "", prevOutput: "", stageIndex: -1, handoff: null, original: "" };
}

export function prepareStagePrompt(run, stageIndex, decision = {}, refs = resolvePrevCompletedRefs(run, stageIndex)) {
  const stage = run.stages[stageIndex];
  const handoffText = decision.handoffText == null ? formatHandoffPackage(refs.handoff) : String(decision.handoffText).trim();
  const receivesHandoff = /\{\{prev_output\}\}/.test(stage.prompt);
  let prompt = renderTemplatePrompt(stage.prompt, { goal: run.goal, cwd: run.cwd, prev_output: handoffText, prev_session: refs.prevSessionId });
  if (handoffText && !receivesHandoff) prompt += `\n\n上一步交接包：\n${handoffText}`;
  if (String(decision.note || "").trim()) prompt += `\n\n人工放行补充说明：\n${String(decision.note).trim()}`;
  return { text: truncateUtf8Bytes(prompt.trim(), MAX_PROMPT_BYTES, SOURCE_TRUNCATION), handoffText, sourceStageIndex: refs.stageIndex };
}
