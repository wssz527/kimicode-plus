import { finiteInt, normalizedStatus } from "./format.js";

const FAILED_STATUSES = new Set([
  "failed",
  "error",
  "errored",
  "timeout",
  "timed_out",
  "denied",
  "rejected",
  "crashed",
  "exception",
  "cancelled",
  "canceled",
  "aborted",
]);

const SUCCESS_STATUSES = new Set([
  "completed",
  "succeeded",
  "success",
  "ok",
  "done",
  "passed",
]);

const INFLIGHT_STATUSES = new Set([
  "running",
  "pending",
  "in_progress",
  "waiting",
  "awaiting_approval",
  "started",
  "queued",
  "streaming",
]);

const STRONG_OUTPUT_FAILURE_RE = /(?:(?:^|\n)\s*(?:---\s*FAIL:|FAIL\t|FAIL\s+\S|npm ERR!|ERR_PNPM_|Command failed|Build failed|Tests? failed|panic:|Traceback \(most recent call last\):|AssertionError:|SyntaxError:|ReferenceError:|TypeError:|fatal:|ERROR:\s|error\[E\d+\]:)|\berror\s+TS\d+:)/m;

const EXIT_CODE_PATTERNS = [
  /(?:process|command)?\s*exited\s+with\s+(?:exit\s+)?(?:code|status)\s*[:=]?\s*(-?\d+)/gi,
  /(?:exit|return)\s*[_ -]?\s*(?:code|status)\s*[:=]\s*(-?\d+)/gi,
  /\b(?:exit|return)[_\s-]+(?:code|status)\s+(-?\d+)\b/gi,
  /(?:退出码|返回码)\s*[:：=]\s*(-?\d+)/gi,
  /\brc\s*=\s*(-?\d+)\b/gi,
];

// Host Bash appends "Command failed with exit code: N." as an authoritative
// terminal receipt (only on real non-zero exits); plain stdout text such as
// "exit code: 0" printed by a program is NOT authoritative evidence.
const HOST_FAILURE_TAIL_RE = /command failed with exit code:\s*(-?\d+)\.?\s*$/i;

function extractHostFailureExitCode(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/);
  const tailLines = lines.slice(Math.max(0, lines.length - 3));
  for (const line of tailLines) {
    const match = HOST_FAILURE_TAIL_RE.exec(line.trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed !== 0 && parsed >= -255 && parsed <= 65535) {
        return parsed;
      }
    }
  }
  return null;
}
export function extractExitCodeFromText(text) {
  if (typeof text !== "string" || !text.trim()) return null;
  const lines = text.split(/\r?\n/);
  const tailWindow = lines.slice(Math.max(0, lines.length - 30)).join("\n");
  const headWindow = lines.slice(0, Math.min(lines.length, 10)).join("\n");
  for (const scope of [tailWindow, headWindow, text]) {
    let found = null;
    for (const pattern of EXIT_CODE_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(scope)) !== null) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed >= -255 && parsed <= 65535) {
          found = parsed;
        }
      }
      if (found !== null) return found;
    }
  }
  return null;
}

function extractExplicitExitCode(obj) {
  if (!obj || typeof obj !== "object") return null;
  const direct = finiteInt(
    obj.exitCode,
    obj.exit_code,
    obj.returnCode,
    obj.return_code,
    obj.returncode,
    obj.statusCode,
    obj.exitStatus,
    obj.exit_status,
  );
  if (direct !== null) return direct;
  const nestedKeys = ["output", "result", "metadata", "meta", "details", "error"];
  for (const key of nestedKeys) {
    const child = obj[key];
    if (child && typeof child === "object" && !Array.isArray(child)) {
      const nested = finiteInt(
        child.exitCode,
        child.exit_code,
        child.returnCode,
        child.return_code,
        child.returncode,
        child.exitStatus,
        child.exit_status,
      );
      if (nested !== null) return nested;
    }
  }
  return null;
}

const BACKGROUND_START_RE = /(?:^|\n)task_id:\s*\S+[\s\S]{0,600}?(?:^|\n)status:\s*(?:running|pending|queued|starting)\b/i;
const BACKGROUND_HINT_RE = /(?:automatic_notification:\s*true|human_shell_hint:|runs in the background|moved this task to the background|started in background|running in background|completion arrives automatically)/i;

function isBackgroundLaunchReceipt(callRecord, outputText) {
  const rawInput = callRecord?.input && typeof callRecord.input === "object"
    ? callRecord.input
    : (callRecord?.arguments && typeof callRecord.arguments === "object" ? callRecord.arguments : null);
  const inputBg = Boolean(
    callRecord?.run_in_background === true
    || callRecord?.runInBackground === true
    || callRecord?.background === true
    || rawInput?.run_in_background === true
    || rawInput?.runInBackground === true
    || rawInput?.background === true,
  );
  const text = String(outputText ?? "");
  const explicitObjCode = extractExplicitExitCode(callRecord);
  if (explicitObjCode !== null) return false;
  if (BACKGROUND_START_RE.test(text)) return true;
  if (inputBg && (BACKGROUND_HINT_RE.test(text) || /^task_id:\s*\S+/im.test(text) || !text.trim())) {
    return true;
  }
  if (/^task_id:\s*\S+/im.test(text) && BACKGROUND_HINT_RE.test(text) && !/^exit_code:\s*-?\d+/im.test(text)) {
    return true;
  }
  return false;
}

function noExecutedTests(output) {
  if (/^\s*(?:no tests (?:to run|ran|collected|found)|0 tests? (?:run|executed))(?:[.!… ]|$)/im.test(output)) return true;
  const goPackages = output.match(/^ok[ \t]+[^\r\n]+/gm) || [];
  return goPackages.length > 0 && goPackages.every(line => line.includes("[no tests to run]"));
}

export function evaluateCommandVerdict(callRecord, outputText) {
  const status = normalizedStatus(callRecord.status || callRecord.outcome || callRecord.state);
  const explicitObjCode = extractExplicitExitCode(callRecord);
  const hasErrorFlag =
    callRecord.isError === true
    || callRecord.is_error === true
    || callRecord.failed === true
    || callRecord.ok === false
    || callRecord.success === false
    || (callRecord.output && typeof callRecord.output === "object" && (
      callRecord.output.isError === true
      || callRecord.output.is_error === true
      || callRecord.output.failed === true
      || callRecord.output.ok === false
      || callRecord.output.success === false
    ));

  const hasErrorField =
    (callRecord.error !== undefined && callRecord.error !== null && callRecord.error !== false && callRecord.error !== "")
    || (typeof callRecord.errorCode === "string" && callRecord.errorCode.trim() !== "")
    || (typeof callRecord.error_code === "string" && callRecord.error_code.trim() !== "")
    || /^错误[:：]/.test(String(outputText ?? "").trim());

  const output = String(outputText ?? "");
  const outputLooksFailed = STRONG_OUTPUT_FAILURE_RE.test(output);
  const hostTailCode = extractHostFailureExitCode(output);
  const inflight = INFLIGHT_STATUSES.has(status) || isBackgroundLaunchReceipt(callRecord, output);
  if (inflight) {
    return { verdict: "running", exitCode: null, exitSource: INFLIGHT_STATUSES.has(status) ? "status" : "background", inferred: false };
  }
  if (explicitObjCode !== null) {
    return {
      verdict: explicitObjCode === 0 ? "passed" : "failed",
      exitCode: explicitObjCode,
      exitSource: "field",
      inferred: false,
      outputWarning: explicitObjCode === 0 && /\b(?:errors?|fail(?:ed|ure|ures)?)\b|错误|失败/i.test(output),
      noTestsRan: explicitObjCode === 0 && noExecutedTests(output),
    };
  }
  if (hasErrorFlag || hasErrorField || FAILED_STATUSES.has(status)) {
    return { verdict: "failed", exitCode: hostTailCode, exitSource: hostTailCode !== null || /^错误[:：]/.test(output.trim()) ? "output" : "status", inferred: hostTailCode !== null || /^错误[:：]/.test(output.trim()) };
  }

  // 4. Text-inferred exit codes: only a non-zero code from the host's authoritative
  // failure tail is trusted. A plain "exit code: 0" printed by a program is not a
  // terminal receipt, so it must never confirm a pass without an authoritative verdict.
  if (hostTailCode !== null) {
    return {
      verdict: "failed",
      exitCode: hostTailCode,
      exitSource: "output",
      inferred: true,
    };
  }
  const inferredTextCode = extractExitCodeFromText(outputText);
  if (inferredTextCode !== null && inferredTextCode !== 0) {
    return {
      verdict: "failed",
      exitCode: inferredTextCode,
      exitSource: "output",
      inferred: true,
    };
  }

  if (outputLooksFailed) {
    return {
      verdict: "failed",
      exitCode: null,
      exitSource: "output",
      inferred: true,
    };
  }

  const hasExplicitOk =
    (callRecord.isError === false
      || callRecord.is_error === false
      || callRecord.ok === true
      || callRecord.success === true
      || SUCCESS_STATUSES.has(status))
    && !outputLooksFailed;

  const inflightPlaceholderOnly = /^\s*[（(]\s*(?:running|pending|input|started|waiting|awaiting_approval)\s*[）)]\s*$/i.test(String(outputText ?? ""));

  if (hasExplicitOk && !inflightPlaceholderOnly) {
    return {
      verdict: "passed",
      exitCode: null,
      exitSource: "status",
      inferred: true,
    };
  }

  return {
    verdict: "unknown",
    exitCode: null,
    exitSource: "unknown",
    inferred: false,
  };
}
