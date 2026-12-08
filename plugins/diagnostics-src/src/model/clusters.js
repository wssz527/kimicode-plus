import { CATEGORY_META, SHELL_TOOL_NAMES } from "./errors.js";
import { normalizeStatusToken, prettyValue } from "./normalize.js";

function parseObjectInput(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function stableShortValue(val, maxLen = 72) {
  if (val === undefined) return "undefined";
  if (val === null) return "null";
  if (typeof val === "string") {
    const compact = val.replace(/\s+/g, " ").trim();
    return compact.length > maxLen ? `"${compact.slice(0, maxLen - 1)}…"` : `"${compact}"`;
  }
  try {
    const json = JSON.stringify(val);
    return json.length > maxLen ? `${json.slice(0, maxLen - 1)}…` : json;
  } catch {
    return String(val);
  }
}

export function diffToolInputs(baseInput, retryInput) {
  const baseEmpty = baseInput === undefined || baseInput === null || baseInput === "";
  const retryEmpty = retryInput === undefined || retryInput === null || retryInput === "";
  if (baseEmpty && retryEmpty) {
    return { identical: true, empty: true, changes: [] };
  }

  const baseObj = parseObjectInput(baseInput);
  const retryObj = parseObjectInput(retryInput);
  if (baseObj && retryObj) {
    const keys = Array.from(new Set([...Object.keys(baseObj), ...Object.keys(retryObj)])).sort();
    const changes = [];
    for (const key of keys) {
      const hasBase = Object.prototype.hasOwnProperty.call(baseObj, key);
      const hasRetry = Object.prototype.hasOwnProperty.call(retryObj, key);
      if (!hasBase && hasRetry) {
        changes.push({ kind: "add", key, text: `+ ${key}: ${stableShortValue(retryObj[key])}` });
      } else if (hasBase && !hasRetry) {
        changes.push({ kind: "del", key, text: `- ${key}: ${stableShortValue(baseObj[key])}` });
      } else {
        const a = JSON.stringify(baseObj[key]);
        const b = JSON.stringify(retryObj[key]);
        if (a !== b) {
          changes.push({
            kind: "mod",
            key,
            text: `~ ${key}: ${stableShortValue(baseObj[key], 44)} → ${stableShortValue(retryObj[key], 44)}`,
          });
        }
      }
    }
    return { identical: changes.length === 0, empty: false, changes };
  }

  const aStr = prettyValue(baseInput, 1000).trim();
  const bStr = prettyValue(retryInput, 1000).trim();
  if (aStr === bStr) {
    return { identical: true, empty: false, changes: [] };
  }
  return {
    identical: false,
    empty: false,
    changes: [
      {
        kind: "mod",
        key: "input",
        text: `~ 参数变更: ${stableShortValue(aStr, 52)} → ${stableShortValue(bStr, 52)}`,
      },
    ],
  };
}
function unwrapInputObject(input) {
  if (input && typeof input === "object" && !Array.isArray(input)) return input;
  if (typeof input === "string") {
    const candidate = input.trim();
    if (candidate.startsWith("{")) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
      } catch {}
    }
  }
  return null;
}

export function shellCwdFromInput(input) {
  const obj = unwrapInputObject(input);
  if (!obj) return "";
  for (const key of ["cwd", "workdir", "workDir", "working_dir", "workingDirectory", "working_directory", "dir"]) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

// Non-target flags whose separate argument value is operational noise rather
// than a target selector (e.g. timeouts, build flags, output paths, headers).
// Target-defining flags (--directory, --cwd, --prefix, -p/--package, -run, -k…)
// and boolean flags (-v, -race, -x, --verbose…) keep the following token so
// distinct targets are never folded together.
const NON_TARGET_VALUE_FLAG_NAMES = new Set([
  "-o", "--output", "--output-file", "--outfile",
  "-ldflags", "-gcflags", "-asmflags", "-timeout", "--timeout",
  "--test-output", "-e", "--env", "--env-file", "-h", "--header",
]);

function isNonTargetValueFlag(tok) {
  if (!/^(?:-{1,2})[a-zA-Z][\w-]*$/.test(tok)) return false;
  return NON_TARGET_VALUE_FLAG_NAMES.has(tok) || NON_TARGET_VALUE_FLAG_NAMES.has(tok.toLowerCase());
}

function commandTargetSignature(command) {
  const text = String(command ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const segments = text.split(/\s*(?:&&|\|\||;)\s*/).filter(Boolean);
  const parts = [];
  let leadCwd = "";
  for (const seg of segments) {
    const cdMatch = /^(?:(?:cd|pushd)\s+)([^\s]+)$/i.exec(seg);
    if (cdMatch) {
      leadCwd = cdMatch[1].replace(/["'`]/g, "");
      continue;
    }
    const stripped = seg.replace(/^(?:(?:cd|pushd)\s+[^\s]+\s*&&\s*)+/i, "");
    const tokens = stripped.split(/\s+/).filter(Boolean);
    const flagLike = /^-{1,2}[a-zA-Z][\w-]*(?:=.*)?$/;
    const flagValueRe = /^[a-z_][\w.:-]*=/i;
    const kept = [];
    for (let i = 0; i < tokens.length && kept.length < 16; i += 1) {
      const tok = tokens[i];
      if (flagLike.test(tok)) {
        const eq = tok.indexOf("=");
        if (eq > 0) {
          const flagName = tok.slice(0, eq);
          const flagVal = tok.slice(eq + 1).replace(/["'`]/g, "");
          if (isNonTargetValueFlag(flagName)) {
            kept.push(flagName.toLowerCase());
          } else {
            kept.push(`${flagName.toLowerCase()}=${flagVal}`);
          }
          continue;
        }
        kept.push(tok);
        const next = tokens[i + 1];
        if (isNonTargetValueFlag(tok)
          && next !== undefined
          && !flagLike.test(next)
          && !flagValueRe.test(next)) {
          i += 1;
        }
        continue;
      }
      if (/^-/i.test(tok)) continue;
      const cleaned = tok.replace(/["'`]/g, "");
      kept.push(i === 0 ? cleaned.toLowerCase() : cleaned);
    }
    if (kept.length > 0) parts.push(kept.join(" "));
  }
  if (leadCwd) parts.unshift(`@cwd:${leadCwd}`);
  return parts.join(" && ");
}

function shellCommandFromInput(input) {
  const obj = unwrapInputObject(input);
  if (obj) {
    for (const key of ["command", "commandLine", "command_line", "cmd", "script", "shell_command"]) {
      if (typeof obj[key] === "string" && obj[key].trim()) return obj[key];
    }
    return "";
  }
  if (typeof input === "string") return input;
  return "";
}

// Target identity for non-shell tools: only the protocol scheme and hostname
// are case-insensitive; file paths and URL path/query parts keep their case so
// /repo/A.txt and /repo/a.txt (and different JSON-string targets) stay apart.
function targetPathSignature(rawTarget) {
  const t = String(rawTarget ?? "").trim();
  if (!t) return "";
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#\s]*)(.*)$/i.exec(t);
  if (!m) return t;
  return `${m[1].toLowerCase()}${m[2].toLowerCase()}${m[3]}`;
}

export function eventTargetSignature(event) {
  if (!event || typeof event !== "object") return "";
  if (event.kind === "turn_error") return "turn";
  const toolLower = String(event.toolName || "").toLowerCase();
  // Structured extraction accepts object inputs and JSON-string inputs alike;
  // only protocol/host parts of URLs are case-insensitive, file paths and URL
  // paths keep their case so /repo/A.txt and /repo/a.txt never merge.
  const input = unwrapInputObject(event.input) || (event.input && typeof event.input === "object" && !Array.isArray(event.input) ? event.input : null);
  const cwd = String(event.cwd || "").trim();
  if (SHELL_TOOL_NAMES.has(toolLower)) {
    const command = shellCommandFromInput(event.input);
    const sig = command ? commandTargetSignature(command) : "";
    if (!sig) {
      return cwd ? `tool:${toolLower}@cwd:${cwd}` : `tool:${toolLower}`;
    }
    // Failures in different working directories are independent even when the
    // command text is identical (`go test -v ./pkg` from pkgA vs pkgB).
    return cwd ? `shell:${sig}@cwd:${cwd}` : `shell:${sig}`;
  }
  const server = String(event.mcpServer || "").trim().toLowerCase();
  if (input && typeof input === "object" && !Array.isArray(input)) {
    for (const key of ["path", "file_path", "file", "filePath", "url", "target", "notebook_path"]) {
      const val = input[key];
      if (typeof val === "string" && val.trim()) {
        const suffix = cwd ? `@cwd:${cwd}` : "";
        return `${server || toolLower}:${targetPathSignature(val.trim())}${suffix}`;
      }
    }
  }
  return cwd
    ? `${server || toolLower}:${toolLower}@cwd:${cwd}`
    : `${server || toolLower}:${toolLower}`;
}

export function normalizeErrorCore(text) {
  return String(text ?? "")
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .trim();
}

export function errorFingerprint(event) {
  if (!event || typeof event !== "object") return "";
  const bits = [];
  bits.push(event.exitCode !== null && event.exitCode !== undefined ? `exit=${event.exitCode}` : "exit=?");
  bits.push(normalizeStatusToken(event.status) || "status=?");
  if (event.errorCode) bits.push(`code=${normalizeErrorCore(event.errorCode)}`);
  const core = normalizeErrorCore(event.firstLine || "");
  if (core) bits.push(`msg=${core.slice(0, 160)}`);
  return bits.join("|");
}

export function fingerprintHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(36);
}

function clusterScope(events) {
  const clusters = [];
  const activeByTarget = new Map();
  const activeById = new Map();
  const byParent = new Map();

  for (const event of events) {
    const target = event.target ?? eventTargetSignature(event);
    if (event.kind === "success") {
      const fingerprints = activeByTarget.get(target);
      if (!fingerprints) continue;
      for (const candidates of fingerprints.values()) {
        for (const candidate of candidates) {
          for (const id of candidate.attemptIds) activeById.delete(id);
        }
      }
      activeByTarget.delete(target);
      continue;
    }
    if (event.kind !== "tool_error" && event.kind !== "turn_error") continue;

    const fingerprint = event.fingerprint ?? errorFingerprint(event);
    let fingerprints = activeByTarget.get(target);
    if (!fingerprints) activeByTarget.set(target, fingerprints = new Map());
    let candidates = fingerprints.get(fingerprint);
    if (!candidates) fingerprints.set(fingerprint, candidates = []);

    const attempt = Number.isFinite(event.attempt) ? event.attempt : null;
    const explicit = event.retryOf ? activeById.get(event.retryOf) : null;
    const ordered = attempt === null ? null : candidates.findLast(candidate =>
      candidate.lastAttempt !== null && attempt > candidate.lastAttempt
      && (!event.parentCallId || !candidate.parentCallId || event.parentCallId === candidate.parentCallId));
    const linked = explicit || ordered;
    if (linked) {
      const { cluster } = linked;
      const diff = diffToolInputs(cluster.rootCause.input, event.input);
      if (diff.identical) cluster.identicalRetryCount += 1;
      cluster.retries.push({
        event,
        mergeReason: explicit ? "显式重试关联" : "尝试次数递增",
        diff,
        attemptNumber: attempt ?? cluster.retries.length + 2,
      });
      if (event.at) cluster.lastAt = event.at;
      if (attempt !== null) {
        linked.lastAttempt = linked.lastAttempt === null ? attempt : Math.max(linked.lastAttempt, attempt);
      }
      if (event.id) {
        linked.attemptIds.add(event.id);
        activeById.set(event.id, linked);
      }
      continue;
    }

    const id = `cluster-${fingerprintHash(JSON.stringify([event.turnId, event.id, target, fingerprint]))}`;
    const cluster = {
      id,
      rootCause: event,
      classification: event.classification || CATEGORY_META.params,
      retries: [],
      lastAt: event.at || "",
      identicalRetryCount: 0,
      parallel: false,
    };
    const candidate = { cluster, lastAttempt: attempt, parentCallId: event.parentCallId, attemptIds: new Set() };
    candidates.push(candidate);
    if (event.id) {
      candidate.attemptIds.add(event.id);
      activeById.set(event.id, candidate);
    }
    if (event.parentCallId) {
      const sibling = byParent.get(event.parentCallId);
      if (sibling) {
        sibling.parallel = true;
        cluster.parallel = true;
      } else {
        byParent.set(event.parentCallId, cluster);
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

export function createClusterCache() {
  let previous = new Map();
  const fingerprints = new WeakMap();
  const signature = event => {
    if (!fingerprints.has(event)) fingerprints.set(event, JSON.stringify(event));
    return fingerprints.get(event);
  };
  return timeline => {
    const scopes = new Map();
    const scopeVersions = new Map();
    const order = new Map();
    let epoch = "";
    for (const event of timeline) {
      if (!event) continue;
      if (event.kind === "boundary") {
        const boundary = event.id ?? order.size;
        if (event.global || !event.turnId) epoch = boundary;
        else scopeVersions.set(event.turnId, boundary);
        continue;
      }
      const key = JSON.stringify([event.turnId || "", event.scope ?? epoch, scopeVersions.get(event.turnId)]);
      let scope = scopes.get(key);
      if (!scope) scopes.set(key, scope = []);
      scope.push(event);
      order.set(event, order.size);
    }

    const next = new Map();
    const results = [];
    for (const [key, events] of scopes) {
      const cached = previous.get(key);
      const signatures = events.map(signature);
      const hit = cached?.signatures.length === events.length
        && signatures.every((value, index) => value === cached.signatures[index]);
      const clusters = hit ? cached.clusters : clusterScope(events);
      const cachedOrder = hit ? cached.events : events;
      next.set(key, { signatures, clusters, events: cachedOrder });
      const positions = new Map(cachedOrder.map((event, index) => [event, index]));
      for (const cluster of clusters) {
        results.push([order.get(events[positions.get(cluster.rootCause)]), cluster]);
      }
    }
    previous = next;
    return results.sort(([left], [right]) => left - right).map(([, cluster]) => cluster);
  };
}

export function clusterFailures(timeline) {
  return createClusterCache()(timeline);
}
