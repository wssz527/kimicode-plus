const TOOL = /[\p{L}\p{N}_.:-]/u;

export function parseRulePattern(pattern) {
  const text = String(pattern ?? "");
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  const fail = (position, message) => ({ error: { position, message } });
  let pos = start;
  while (pos < end && TOOL.test(text[pos])) pos += 1;
  const tool = text.slice(start, pos);
  if (!tool) return fail(pos, "请填写有效的工具名。");
  if (pos === end) return { tool, argument: null };
  if (text[pos] !== "(") return fail(pos, "工具名后只能跟参数括号。");
  const open = pos;
  const stack = [open];
  let quote = "";
  let quotePosition = 0;
  for (pos += 1; pos < end; pos += 1) {
    const char = text[pos];
    if (char === "\\") {
      if (pos + 1 >= end) return fail(pos, "转义符后缺少字符。");
      pos += 1;
    } else if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'" || char === "`") {
      quote = char;
      quotePosition = pos;
    } else if (char === "(") {
      stack.push(pos);
    } else if (char === ")") {
      stack.pop();
      if (stack.length > 0) continue;
      const argument = text.slice(open + 1, pos).trim();
      if (!argument || /^(?:"\s*"|'\s*'|`\s*`)$/.test(argument)) return fail(open + 1, "参数模式不能为空。");
      if (pos + 1 < end) return fail(pos + 1, "参数括号后有多余字符。");
      return { tool, argument };
    }
  }
  return quote ? fail(quotePosition, "引号没有闭合。") : fail(stack.at(-1), "左括号没有闭合。");
}

export function validateRulePattern(pattern) {
  const { error } = parseRulePattern(pattern);
  return error ? `第 ${error.position + 1} 个字符：${error.message}` : null;
}

function patternMatches(pattern, argument) {
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let expression = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length) expression += escape(pattern[++i]);
    else if (char === "*") expression += ".*";
    else if (char === "?") expression += ".";
    else expression += escape(char);
  }
  return new RegExp(`^${expression}$`, "s").test(argument);
}

export function simulateRules(rules, input, { project = true } = {}) {
  const text = String(input ?? "").trim();
  if (!text) return null;
  const call = /^[\p{L}\p{N}_.:-]+(?:\(|$)/u.test(text) ? parseRulePattern(text) : { tool: "bash", argument: text };
  if (call.error) return { error: call.error };
  for (const [index, rule] of rules.entries()) {
    if (rule.scope === "project" && !project) continue;
    const parsed = parseRulePattern(rule.pattern);
    if (parsed.tool === call.tool && (parsed.argument === null || (call.argument !== null && patternMatches(parsed.argument, call.argument)))) {
      return { index, decision: rule.decision };
    }
  }
  return { index: -1, decision: null };
}
