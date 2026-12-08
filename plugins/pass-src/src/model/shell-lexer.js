const MAX_COMMAND_LENGTH = 4096;
const UNSAFE_UNQUOTED = new Set(";|<>&()`$*?[]{}~!#%^");
const WINDOWS_UNSAFE_CHAR = /["'`%$^!&|<>;()*?[\]{}~\n\r]/;
const CONTROL_CHARACTER = /[\x00-\x08\x0a-\x1f\x7f]/;

export function tokenizeCommand(command, { windows = false } = {}) {
  const reject = (error, code = "PARSE_ERROR") => ({ ok: false, tokens: [], error, code });
  if (typeof command !== "string") return reject("命令内容不是字符串");
  if (command.length > MAX_COMMAND_LENGTH) return reject(`命令长度超过 ${MAX_COMMAND_LENGTH} 字符安全上限`, "COMMAND_TOO_LONG");
  if (CONTROL_CHARACTER.test(command)) return reject("命令包含换行或控制字符", "SHELL_METACHAR_BLOCKED");
  if (windows) {
    if (WINDOWS_UNSAFE_CHAR.test(command)) {
      return reject("无法确认这条命令在 Windows Shell 中的字面参数语义，需手动确认", "SHELL_METACHAR_BLOCKED");
    }
    const tokens = [];
    let value = "";
    let inToken = false;
    const push = () => {
      if (inToken) tokens.push({ value, quoted: false });
      value = "";
      inToken = false;
    };
    for (let i = 0; i < command.length; i += 1) {
      const ch = command[i];
      if (ch === " " || ch === "\t") {
        push();
      } else if (UNSAFE_UNQUOTED.has(ch)) {
        return reject(`存在 Shell 展开、运算符或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
      } else {
        value += ch;
        inToken = true;
      }
    }
    push();
    return { ok: true, tokens };
  }
  const tokens = [];
  let value = "";
  let inToken = false;
  let quoted = false;
  let quote = "";
  const push = () => {
    if (inToken) tokens.push({ value, quoted });
    value = "";
    inToken = false;
    quoted = false;
  };
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote === "'") {
      if (ch === quote) quote = "";
      else value += ch;
      continue;
    }
    if (ch === "\\") {
      const following = command[i + 1];
      if (following === undefined) return reject("命令存在未闭合转义字符");
      // In POSIX double quotes, backslash keeps its literal byte before other characters.
      if (quote && !'\\"$`'.includes(following)) value += ch;
      else {
        value += following;
        i += 1;
      }
      inToken = true;
      continue;
    }
    if (quote === '"') {
      if (ch === quote) quote = "";
      else if (ch === "$" || ch === "`" || ch === "!" || ch === "%") {
        return reject(`双引号内存在 Shell 展开或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
      } else value += ch;
      continue;
    }
    if (ch === " " || ch === "\t") push();
    else if (ch === "'" || ch === '"') {
      quote = ch;
      quoted = true;
      inToken = true;
    } else if (UNSAFE_UNQUOTED.has(ch)) {
      return reject(`存在 Shell 展开、运算符或歧义（${ch}）`, "SHELL_METACHAR_BLOCKED");
    } else {
      value += ch;
      inToken = true;
    }
  }
  if (quote) return reject("命令存在未闭合引号");
  push();
  return { ok: true, tokens };
}
