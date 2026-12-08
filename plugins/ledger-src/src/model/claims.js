import { CATEGORY_LABEL_MAP, prepareCommand, scopeWords } from "./command-classify.js";
import { normalizeCwd } from "./shell-parser.js";
import { truncateLine } from "./format.js";

const CLAIM_POSITIVE_PATTERNS = [
  /(?:全部|所有|均|都|已经?|顺利|完整)?(?:测试|单测|单元测试|集成测试|回归测试|用例|检验|检查|校验|构建|编译|打包|验收|验证|类型检查|静态检查|语法检查)\s*(?:均|都)?(?:已|已经|全部)?(?:通过|成功|无误|绿灯|通过无误)/,
  /(?:已|已经|均已|全部|顺利)(?:通过|完成)(?:全部|所有)?(?:测试|单测|构建|编译|检查|校验|验证|验收)/,
  /(?:已|已经|均已|全部|顺利)?(?:验证|核验|校验)(?:通过|无误|成功|正常|完成)/,
  /(?:测试|单测|构建|编译|类型检查|静态检查|验证|验收)\s*(?:结果)?(?:全部)?(?:正常|无报错|无错误|零错误|没有错误|0\s*失败)/,
  /(?:所有|全部)(?:用例|测试|检查|验证)\s*(?:均|都)?(?:通过|绿灯|成功)/,
  /\b(?:all\s+)?(?:unit\s+|integration\s+)?tests?\s+(?:are\s+)?pass(?:ed|ing)?\b/i,
  /\b(?:build|compilation)\s+(?:has\s+)?(?:succeeded|passed)\b/i,
  /\bcompiled?\s+successfully\b/i,
  /\b(?:typecheck|type-check|lint|go\s+vet|checks?|verification)\s+(?:all\s+)?pass(?:ed|ing)?\b/i,
  /\bno\s+(?:type|lint|build|compile|syntax|test)\s+errors?\b/i,
  /\b(?:build|tests?|changes?|fix|typecheck|lint|package)\s+(?:are\s+|is\s+|has\s+been\s+|have\s+been\s+)?verified\b/i,
  /\bverified\s+(?:successfully|cleanly|with\s+no\s+errors|working|ok|all\s+(?:tests?|checks?|builds?))\b/i,
  /\b(?:everything|all\s+checks)\s+pass(?:ed|es)?\b/i,
];

const POSITIVE_ZERO_DEFECT_RE = /(?:无|零|没有(?:发现|出现)?|未见|未发现|0\s*个?)\s*(?:任何)?\s*(?:报错|错误|失败|异常|警告|问题)/g;

const CLAIM_NEGATION_OR_FUTURE_PATTERNS = [
  /(?:尚未|还未|未能|未曾|暂未|无法|不能|不会|没有|没|不|未)\s*(?:能|完全|全部|真正)?\s*(?:运行|执行|完成|通过|验证|测试|构建|编译|检查|打包|验收)/,
  /(?:未通过|没通过|没有通过|不通过|未验证|未测试|未运行|未执行|待核实|待验证|跳过(?:了)?(?:全部|所有)?(?:测试|构建|检查|验证)|已跳过)/,
  /(?:失败|报错|出错|异常|挂了)/,
  /(?:准备|即将|计划|打算|应该|需要|请(?:先|重新|帮我|自行)?|待)\s*(?:去|再|先|重新)?\s*(?:运行|执行|验证|测试|构建|编译|检查|打包|验收)/,
  /(?:如果|若|只要|直到|除非)\s*[^，。；,!?;]{0,18}(?:测试|构建|编译|检查|验证|验收|用例)?\s*(?:通过|成功|无误)/,
  /\b(?:not\s+yet|haven't|hasn't|didn't|did\s+not|failed\s+to|cannot|can't|unable\s+to|could\s+not|won't|will\s+not)\s+(?:run|ran|execute|executed|verify|verified|test|tested|build|built|compile|compiled|pass|passed|check|checked|complete|completed)\b/i,
  /\b(?:tests?|build|compilation|checks?|lint|typecheck|verification)\s+(?:have\s+|has\s+|are\s+|is\s+)?(?:not\s+passed|failed|failing|broken|did\s+not\s+pass|didn't\s+pass)\b/i,
  /\b(?:will|going\s+to|need\s+to|needs\s+to|should|must|please)\s+(?:run|execute|verify|test|build|check|pass)\b/i,
  /\b(?:if|once|until|unless|before)\s+(?:all\s+)?(?:the\s+)?(?:tests?|build|checks?|verification)\s+(?:pass|succeed|complete)/i,
  /\b(?:skip(?:ped|ping)?\s+(?:all\s+|the\s+)?(?:tests?|build|checks?|verification)|unverified)\b/i,
  /[？?]$/,
];

const CLAIM_DOMAIN_PATTERNS = [
  { id: "test", re: /(?:测试|单测|单元测试|集成测试|回归测试|用例|\btests?\b|\bpytest\b|\bvitest\b|\bjest\b|\bgo\s+test\b|\bunittest\b)/i },
  { id: "build", re: /(?:构建|编译|\bbuild\b|\bcompil(?:e|ed|ation)\b|\bbundle\b)/i },
  { id: "lint", re: /(?:类型检查|静态检查|语法检查|代码检查|格式检查|\btypecheck\b|\btype-check\b|\blint\b|\btsc\b|\bgo\s+vet\b|\beslint\b|\bnode\s+--check\b)/i },
  { id: "verify", re: /(?:打包|验收|发布校验|\bpackage\b|\bacceptance\b|\bpackaging\b)/i },
];
function stripFencedCodeBlocks(markdown) {
  return String(markdown ?? "").replace(/```[\s\S]*?```/g, "\n");
}

function cleanSentenceForClaim(raw) {
  return String(raw ?? "")
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s+/, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/__(.*?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function splitCandidateSentences(text) {
  const withoutCode = stripFencedCodeBlocks(text);
  const lines = withoutCode.split(/\r?\n/);
  const sentences = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Skip markdown table divider rows or unchecked TODO task items
    if (/^\|?[-:\s|]+\|?$/.test(trimmed)) continue;
    if (/^(?:[-*+•]|\d+[.)、])?\s*\[\s\]\s*/.test(trimmed)) continue;
    const parts = trimmed.split(/(?<=[。！？；!?;])|(?<=\.)\s+(?=[A-Z\u4e00-\u9fa5])/);
    for (const part of parts) {
      const cleaned = cleanSentenceForClaim(part);
      if (cleaned.length >= 4 && cleaned.length <= 360) {
        sentences.push(cleaned);
      }
    }
  }
  return sentences;
}

function detectClaimDomains(sentence) {
  const domains = [];
  for (const rule of CLAIM_DOMAIN_PATTERNS) {
    if (rule.re.test(sentence)) domains.push(rule.id);
  }
  return domains;
}

function isPositiveVerificationClaim(sentence) {
  if (!CLAIM_POSITIVE_PATTERNS.some(re => re.test(sentence))) return false;
  const normalizedForNeg = sentence
    .replace(POSITIVE_ZERO_DEFECT_RE, "正常")
    .replace(/\b(?:0|zero|no)\s+(?:failed|failing|errors?|failures?)\b/gi, "clean");
  if (CLAIM_NEGATION_OR_FUTURE_PATTERNS.some(re => re.test(normalizedForNeg))) return false;
  return true;
}

const BROAD_SCOPE_CLAIM_RE = /(?:所有|全部|全量|全套|完整|整体)\s*(?:单元|集成|回归|验收)?\s*(?:测试|单测|用例|检查|构建|验证|套件)|(?:all|entire|whole|full)\s+(?:unit\s+|integration\s+)?(?:tests?|test\s+suite|suite|checks?|builds?)|everything\s+(?:passed|passes|green)/i;
const SPECIFIC_TOOL_CLAIM_RULES = [
  { id: "go-test", label: "go test", claimRe: /\bgo\s+test\b/i, cmdRe: /\bgo\s+test\b/i },
  { id: "go-vet", label: "go vet", claimRe: /\bgo\s+vet\b/i, cmdRe: /\bgo\s+vet\b/i },
  { id: "typecheck", label: "typecheck/tsc", claimRe: /\b(?:typecheck|tsc)\b|类型检查/i, cmdRe: /\b(?:typecheck|tsc)\b/i },
  { id: "eslint", label: "eslint", claimRe: /\beslint\b/i, cmdRe: /\beslint\b/i },
  { id: "pytest", label: "pytest", claimRe: /\bpytest\b/i, cmdRe: /\bpytest\b/i },
  { id: "vitest", label: "vitest", claimRe: /\bvitest\b/i, cmdRe: /\bvitest\b/i },
  { id: "jest", label: "jest", claimRe: /\bjest\b/i, cmdRe: /\bjest\b/i },
  { id: "cargo-test", label: "cargo test", claimRe: /\bcargo\s+test\b/i, cmdRe: /\bcargo\s+test\b/i },
  { id: "acceptance", label: "acceptance", claimRe: /\bacceptance(?:\.py)?\b|验收脚本/i, cmdRe: /\bacceptance(?:\.py)?\b/i },
  { id: "npm-build", label: "npm run build", claimRe: /\bnpm\s+run\s+build\b/i, cmdRe: /\bnpm\s+run\s+build\b/i },
  { id: "npm-test", label: "npm test", claimRe: /\bnpm\s+(?:run\s+)?test\b/i, cmdRe: /\bnpm\s+(?:run\s+)?test\b/i },
];

const NAMED_CASE_RE = /(?<![\w./-])(?:Test[A-Z0-9]\w*|test_[a-zA-Z0-9_]+)(?![\w./-])/g;
const PATH_RE = /(?:^|[\s`「（(])((?:\.{0,2}\/)?(?:[\w@-]+\/)*[\w@.-]+(?:\/[\w.@:-]+)+\/?|\.\/[\w@.-]+\/?|[\w.-]+\.(?:py|[cm]?[jt]sx?)(?:::[\w:]+)?)(?=$|[^\w./-])/gi;
const LOCAL_SCOPE_RE = /(?:定向|局部|单个|单文件|这个|该)(?:的)?(?:测试|单测|用例)|\b(?:targeted|selected|specific) tests?\b/i;
const EXTRA_POSITIVE_RE = /(?:测试|单测|构建|检查)[^。；.!?]{0,22}(?:跑通|绿灯)|\b(?:build\s*(?:&|and|\+)\s*tests?|tests?|build)\s+(?:is\s+|are\s+)?green\b/i;
const NAMED_POSITIVE_RE = /(?:已(?:经)?|均|都)?\s*(?:通过|成功|跑通)|\bpass(?:ed|es)?\b/i;
const SCOPE_NAMES = /(?:定向|局部|单个|单文件)\s+([A-Za-z_][\w:-]*)|[「“]([A-Za-z_][\w:-]*)[」”]|\b(?:test|case|crate|package)\s+([A-Za-z_][\w:-]*)\s+(?:passed|passes)\b/gi;

function scopeKey(text) {
  const [first] = scopeWords(text);
  return first;
}

function claimScope(text) {
  const names = text.match(NAMED_CASE_RE) || [];
  const tools = [...text.matchAll(SCOPE_NAMES)].map(match => match[1] || match[2] || match[3]);
  const paths = [...text.matchAll(PATH_RE)].map(match => match[1]);
  const keys = [...new Set([...names, ...paths, ...tools].map(scopeKey).filter(Boolean))];
  return { keys, test: names.length > 0, unspecifiedLocal: LOCAL_SCOPE_RE.test(text) && keys.length === 0 };
}

function claimDescriptor(text) {
  const scope = claimScope(text);
  const tools = SPECIFIC_TOOL_CLAIM_RULES.filter(rule => rule.claimRe.test(text));
  if (!isPositiveVerificationClaim(text)
    && !((EXTRA_POSITIVE_RE.test(text) || (scope.keys.length || scope.unspecifiedLocal || tools.length) && NAMED_POSITIVE_RE.test(text))
      && !CLAIM_NEGATION_OR_FUTURE_PATTERNS.some(re => re.test(text)))) return null;
  const domains = detectClaimDomains(text);
  if (domains.length === 0 && (scope.test || (scope.keys.length && NAMED_POSITIVE_RE.test(text)))) domains.push("test");
  return {
    text,
    domains: domains.length ? domains : ["any"],
    tools,
    scope,
    broad: BROAD_SCOPE_CLAIM_RE.test(text),
  };
}

export function describeClaims(text) {
  return [...new Set(splitCandidateSentences(text))].map(claimDescriptor).filter(Boolean);
}

function lowerBound(items, seq) {
  let lower = 0;
  let upper = items.length;
  while (lower < upper) {
    const middle = (lower + upper) >>> 1;
    if (items[middle].seq < seq) lower = middle + 1;
    else upper = middle;
  }
  return lower;
}

function bucketFor(index, key) {
  let bucket = index.get(key);
  if (!bucket) index.set(key, bucket = { all: [], full: [], targeted: [], byScope: new Map() });
  return bucket;
}

const EVIDENCE_PRIORITY = { passed: 0, unknown: 1, failed: 2 };

function addEvidence(items, entry) {
  const prior = items.at(-1);
  if (prior?.seq !== entry.seq) items.push(entry);
  else if (EVIDENCE_PRIORITY[entry.result] >= EVIDENCE_PRIORITY[prior.result]) items[items.length - 1] = entry;
}

export function createEvidenceIndex(commands, editSeqs = []) {
  const index = new Map();
  const edits = editSeqs.filter(Number.isFinite).map(seq => ({ seq })).sort((a, b) => a.seq - b.seq);
  for (const cmd of commands) {
    for (const segment of cmd.segments) {
      if (segment.outsideRepo) continue;
      const knownExit = cmd.exitSource === "field" && Number.isInteger(cmd.exitCode);
      let result = "unknown";
      if (segment.exitAttribution === "direct" && cmd.receiptVerdict !== "running") {
        if (knownExit && cmd.exitCode === 0 && cmd.receiptVerdict === "passed" && !cmd.noTestsRan) result = "passed";
        else if (segment.failureAttributable && (knownExit && cmd.exitCode !== 0 || cmd.receiptVerdict === "failed")) result = "failed";
      }
      const entry = { cmd, segment, seq: cmd.seq, result };
      const keys = [...segment.categories, "any", ...segment.toolIds];
      for (const category of segment.categories) {
        for (const tool of segment.toolIds) keys.push(`${category}/${tool}`);
      }
      for (const key of keys) {
        const bucket = bucketFor(index, key);
        addEvidence(bucket.all, entry);
        if (segment.scope === "full") addEvidence(bucket.full, entry);
        else {
          addEvidence(bucket.targeted, entry);
          for (const scope of new Set(segment.scopeKeys)) {
            if (!bucket.byScope.has(scope)) bucket.byScope.set(scope, []);
            addEvidence(bucket.byScope.get(scope), entry);
          }
        }
      }
    }
  }
  const latest = (items, seq) => items?.[lowerBound(items, seq) - 1];
  return { index, latest, lastEdit: seq => latest(edits, seq)?.seq ?? -1 };
}

function newest(entries) {
  return entries.reduce((latest, entry) => {
    if (!entry) return latest;
    if (!latest || entry.seq > latest.seq) return entry;
    if (entry.seq === latest.seq && entry.result !== "passed" && latest.result === "passed") return entry;
    return latest;
  }, undefined);
}

function evidenceFor(desc, seq, evidence) {
  const lastEdit = evidence.lastEdit(seq);
  const { keys, unspecifiedLocal } = desc.broad ? { keys: [], unspecifiedLocal: false } : desc.scope;
  const requirements = [...desc.domains.map(domain => ({ key: domain, label: CATEGORY_LABEL_MAP[domain] || "构建、测试或检查" })), ...desc.tools.map(tool => ({ key: tool.id, label: tool.label }))];
  return requirements.map(({ key, label }) => {
    const toolKeys = desc.tools.map(tool => `${key}/${tool.id}`).filter(toolKey => evidence.index.has(toolKey));
    // A claim that names a tool cannot use an unrelated command in its domain.
    const buckets = (toolKeys.length ? toolKeys : [key]).map(bucketKey => evidence.index.get(bucketKey)).filter(Boolean);
    const pick = entries => newest(entries.map(items => evidence.latest(items, seq)));
    const any = pick(buckets.map(bucket => bucket.all));
    if (!any) return { label, kind: "missing" };
    let entry;
    if (keys.length) {
      const scoped = [];
      for (const bucket of buckets) {
        for (const scope of keys) {
          const items = bucket.byScope.get(scope);
          const candidate = evidence.latest(items, seq);
          if (candidate && keys.every(scopeKey => candidate.segment.scopeKeys.includes(scopeKey))) scoped.push(candidate);
        }
      }
      entry = newest(scoped);
      if (!entry) return { label, kind: "scope", entry: any };
    } else if (unspecifiedLocal && !desc.broad) {
      entry = pick(buckets.map(bucket => bucket.targeted));
      if (!entry) return { label, kind: "scope", entry: any };
    } else {
      const full = pick(buckets.map(bucket => bucket.full));
      if (any.result === "failed" || any.result === "unknown" && any.segment.exitAttribution !== "direct") entry = any;
      else if (full && full.seq > lastEdit && full.result !== "unknown") entry = full;
      else if (any.segment.scope === "targeted") return { label, kind: "scope", entry: any };
      else entry = any;
    }
    const kind = entry.result === "passed" && entry.seq < lastEdit ? "stale" : entry.result;
    return { label, kind, entry };
  });
}

function summarizeMatches(desc, matches) {
  const priority = ["failed", "unknown", "stale", "scope", "missing"];
  const issue = priority.map(kind => matches.find(match => match.kind === kind)).find(Boolean);
  const status = issue?.kind === "failed" ? "contradicted" : (issue ? "claim_only" : "confirmed");
  const command = issue?.entry?.cmd;
  const shellToken = issue?.entry?.segment;
  const name = command && `「${truncateLine(command.command, 115)}」`;
  let reason;
  if (!issue) {
    reason = "找到对应的真实命令，验证步骤的退出码明确为 0。";
  } else if (issue.kind === "failed") {
    const result = command.exitCode != null ? `退出码 ${command.exitCode}` : "执行失败";
    reason = `${name}实际${result}${command.inferred ? "（基于日志推断）" : ""}，与通过的说法矛盾。`;
  } else if (issue.kind === "unknown") {
    const note = shellToken.exitReason || command.exitReason;
    reason = note ? `${name}退出码归属存疑：${note}。` : `${name}${command.verdict === "running" ? "仍在运行" : "缺少可核对的结构化退出码"}。`;
  } else if (issue.kind === "scope") {
    const actual = shellToken.scopeTargets.join("、") || "未指定对应目标";
    const claimed = desc.scope.keys.length ? desc.scope.keys.join("、") : (desc.scope.unspecifiedLocal ? "所述局部范围" : "全量范围");
    reason = `范围不足：${name}实际覆盖「${truncateLine(actual, 115)}」，声明范围为「${claimed}」。`;
  } else if (issue.kind === "stale") {
    reason = `${name}通过后又有文件修改，最新改动缺少验证回执。`;
  } else {
    reason = `这条回复之前缺少「${issue.label}」的命令回执。`;
  }
  const unique = new Map();
  for (const match of matches) {
    if (!match.entry) continue;
    const { cmd, segment, result } = match.entry;
    const verdict = result === "unknown" && cmd.verdict === "running" ? "running" : result;
    const item = { id: cmd.id, command: cmd.command, verdict, exitCode: cmd.exitCode, category: cmd.category,
      exitAttribution: segment.exitAttribution, exitReason: segment.exitReason || cmd.exitReason, inferred: cmd.inferred };
    if (!unique.has(cmd.id) || verdict !== "passed") unique.set(cmd.id, item);
  }
  return { status, reason, evidenceCommandIds: [...unique.keys()], evidenceCommands: [...unique.values()] };
}

export function verifyClaimSubset(claims, commands, editSeqs, repoRootCwd) {
  const evidence = createEvidenceIndex(commands.map(cmd => cmd.segments ? cmd : prepareCommand(cmd, repoRootCwd)), editSeqs);
  return claims.map(claim => {
    const description = claimDescriptor(claim.text);
    const result = description ? summarizeMatches(description, evidenceFor(description, claim.seq, evidence))
      : { status: "claim_only", reason: "已选命令缺少对应的核对回执。", evidenceCommandIds: [], evidenceCommands: [] };
    return { ...claim, ...result };
  });
}

export function matchClaimAgainstCommands(claim, commands, { seq = Infinity, editSeqs = [], repoRootCwd = "" } = {}) {
  const desc = typeof claim === "string" ? claimDescriptor(claim) : claim;
  if (!desc) return null;
  const prepared = commands.map((cmd, i) => cmd.segments ? cmd : prepareCommand({ ...cmd, seq: cmd.seq ?? i, exitSource: cmd.exitSource ?? (Number.isInteger(cmd.exitCode) ? "field" : "unknown") }, normalizeCwd(repoRootCwd)));
  const evidence = createEvidenceIndex(prepared.sort((a, b) => a.seq - b.seq), editSeqs);
  return summarizeMatches(desc, evidenceFor(desc, seq, evidence));
}

export function extractAndVerifyClaims(assistantMessages, commands, editSeqs = [], repoRootCwd = "", previous = new Map()) {
  const prepared = commands.map(cmd => cmd.segments ? cmd : prepareCommand({ ...cmd, exitSource: cmd.exitSource ?? (Number.isInteger(cmd.exitCode) ? "field" : "unknown") }, normalizeCwd(repoRootCwd)));
  const evidence = createEvidenceIndex(prepared.sort((a, b) => a.seq - b.seq), editSeqs);
  const claims = [];
  const cache = new Map();
  let recomputed = 0;
  for (const msg of assistantMessages) {
    const old = previous.get(msg.id);
    const reuse = old?.text === msg.text;
    const descriptions = reuse ? old.descriptions : describeClaims(msg.text);
    const results = [];
    descriptions.forEach((desc, index) => {
      const matches = evidenceFor(desc, msg.seq, evidence);
      const fingerprint = matches.map(match => [match.kind, match.entry?.cmd.evidenceKey ?? match.entry?.cmd.id, match.entry?.segment.argv]);
      const signature = JSON.stringify(fingerprint);
      const cached = reuse && old.results[index];
      const result = cached?.signature === signature ? cached.result : summarizeMatches(desc, matches);
      if (result !== cached?.result) recomputed += 1;
      results.push({ signature, result });
      claims.push({ id: `claim-${msg.id}-${index + 1}`, seq: msg.seq, messageId: msg.id, turnId: msg.turnId, at: msg.at,
        text: desc.text, domains: desc.domains, ...result });
    });
    cache.set(msg.id, { text: msg.text, descriptions, results });
  }
  return Object.assign(claims, { cache, recomputed });
}
