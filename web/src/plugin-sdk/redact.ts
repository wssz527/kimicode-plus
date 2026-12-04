export interface PluginRedactor {
  text(input: string): string;
  value<T = unknown>(input: T): T;
}

export function createRedactor(): PluginRedactor {
  const mask = "[REDACTED]";
  const tokenStatistics = new Set([
    "maxtokens", "maxinputtokens", "maxoutputtokens", "inputtokens", "outputtokens", "totaltokens",
    "prompttokens", "completiontokens", "tokencount", "tokenusage", "tokenlimit", "budgettokens",
    "cachereadtokens", "cachecreationtokens", "cachewritetokens", "reasoningtokens", "contexttokens", "thinkingtokens",
  ]);
  const sensitivePart = /(?:^|[_.-])(?:tokens?|keys?|secrets?|passwords?|passwds?|pwd|pass|auth|authorization|cookies?|credentials?|apikeys?|apisecrets?|privatekeys?|accesskeys?|webhooks?|bearer|dsn|sessionid|sig|signature|sign)(?:$|[_.-])/;
  const sensitiveName = /(?:^|[_.-])(?:connection[_-]?strings?|session[_-]id|x[_-]ekd[_-]bridge)(?:$|[_.-])/;
  const secretHeader = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-ekd-bridge)$/i;
  const shapes: Array<[RegExp, string]> = [
    [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, mask],
    [/\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+/g, mask],
    [/\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}\b|AIza[A-Za-z0-9_-]{30,}|hf_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|ya29\.[A-Za-z0-9_-]{20,})/g, mask],
    [/\/bot\d+:[A-Za-z0-9_-]+/gi, mask],
    [/\b(https?:\/\/)[^\s/:@?#"'<>]+:[^\s/@?#"'<>]+@/gi, `$1${mask}@`],
    [/([?&](?:access_token|api_key|apikey|token|secret|password|passwd|pwd|key|auth|sig|signature|sign|credential)=)[^&\s#]+/gi, `$1${mask}`],
    [/(#pair=)[^\s&#"']+/gi, `$1${mask}`],
    [/\b(Bearer|Basic)[ \t]+[A-Za-z0-9._~+/=-]+/gi, `$1 ${mask}`],
  ];

  function isSensitiveKey(key: string): boolean {
    const name = key.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    return !tokenStatistics.has(name.replace(/[_.-]/g, "")) && (sensitivePart.test(name) || sensitiveName.test(name));
  }

  function text(input: string): string {
    let output = input;
    for (const [pattern, replacement] of shapes) output = output.replace(pattern, replacement);

    const heads = /(?<![?&#/\w$-])(?:(-H|--header|-e|--env)(?:[ \t]*=[ \t]*|[ \t]+)["']?([A-Za-z_$][\w$-]*)["']?[ \t]*[:=][ \t]*|(--[A-Za-z][\w-]*)["']?(?:[ \t]*=[ \t]*|[ \t]+)|([A-Za-z_$][\w$-]*)["']?[ \t]*[:=][ \t]*)/gi;
    const lineEnd = /[\r\n]/g;
    const chunks: string[] = [];
    let cursor = 0;
    for (let match = heads.exec(output); match; match = heads.exec(output)) {
      const [, option, name = "", flag, key = ""] = match;
      const sensitive = option
        ? (/^(?:-e|--env)$/i.test(option) ? isSensitiveKey(name) : secretHeader.test(name))
        : isSensitiveKey(flag || key);
      if (!sensitive) {
        if (option) heads.lastIndex = match.index + option.length;
        continue;
      }
      lineEnd.lastIndex = heads.lastIndex;
      const end = lineEnd.exec(output)?.index ?? output.length;
      if (end === heads.lastIndex) continue;
      chunks.push(output.slice(cursor, heads.lastIndex), mask);
      cursor = end;
      heads.lastIndex = end;
    }
    return chunks.length ? chunks.join("") + output.slice(cursor) : output;
  }

  function walk(input: unknown, seen: WeakMap<object, unknown>): unknown {
    if (typeof input === "string") {
      const candidate = input.trim();
      if ((candidate.startsWith("{") && candidate.endsWith("}")) || (candidate.startsWith("[") && candidate.endsWith("]"))) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(candidate);
        } catch {
          return text(input);
        }
        return JSON.stringify(walk(parsed, seen));
      }
      return text(input);
    }
    if (input === null || typeof input !== "object") return input;
    if (seen.has(input)) return seen.get(input);
    seen.set(input, mask);
    const output = Array.isArray(input)
      ? input.map(item => walk(item, seen))
      : Object.fromEntries(Object.keys(input).map(key => [key, isSensitiveKey(key) ? mask : walk((input as Record<string, unknown>)[key], seen)]));
    seen.set(input, output);
    return output;
  }

  return {
    text,
    value<T = unknown>(input: T): T {
      return walk(input, new WeakMap()) as T;
    },
  };
}

const redactor = createRedactor();

export function redactSensitiveText(input: string): string {
  return redactor.text(input);
}

export function redactSensitiveValue<T = unknown>(input: T): T {
  return redactor.value(input);
}
