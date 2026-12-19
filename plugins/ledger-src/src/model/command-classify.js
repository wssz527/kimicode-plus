import { analyzeShellExitAttribution, commandName, normalizeCwd, resolveCwd } from "./shell-parser.js";

export const COMMAND_CATEGORIES = Object.freeze([
  { id: "build", label: "构建" },
  { id: "test", label: "测试" },
  { id: "lint", label: "类型/检查" },
  { id: "verify", label: "打包/验收" },
  { id: "other", label: "其他命令" },
]);

export const CATEGORY_LABEL_MAP = Object.freeze({
  build: "构建",
  test: "测试",
  lint: "类型/检查",
  verify: "打包/验收",
  other: "其他命令",
});

export const VERIFICATION_CATEGORIES = new Set(["build", "test", "lint", "verify"]);

const CATEGORY_RULES = [
  {
    id: "verify",
    patterns: [
      /^(?:.*\/)?(?:acceptance|acceptance_m5)\.py\b/i,
      /^(?:.*\/)?scripts\/(?:package|verify|release|sync_cnb_release|notices)[\w.-]*\b/i,
      /^\bplugin-release\s+(?:package|verify)\b/i,
      /^\b(?:npm|pnpm|yarn)\s+pack\b/i,
      /^\b(?:cargo|helm|mvn|gradle)\s+package\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+build\b/i,
      /^\btwine\s+check\b/i,
      /^\bdocker\s+build\b/i,
      /^(?:.*\/)?verify[-_][\w.-]+\.(?:m?js|cjs|py|sh)\b/i,
      /^\b(?:playwright|cypress)\s+(?:test|run)\b/i,
      /^(?:\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?)?(?:e2e|smoke[-_]?test)\b/i,
      /^\bgh\s+release\b/i,
    ],
  },
  {
    id: "test",
    patterns: [
      /^\bgo\s+test\b/i,
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|test:[\w:-]+|vitest|jest)\b/i,
      /^\b(?:vitest|jest|mocha|ava|tap|pytest|py\.test|rspec|phpunit|ctest)\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+(?:pytest|unittest)\b/i,
      /^\bnode\s+--test\b/i,
      /^\b(?:cargo|dotnet|flutter|swift|mix|zig)\s+test\b/i,
      /^\b(?:mvn|mvnw|gradle|gradlew)\s+(?:[\w:-]+\s+)*test\b/i,
      /^(?:.*\/)?test_[\w.-]+\.(?:py|m?js|ts|sh|cmd|bat|ps1)\b/i,
      /^(?:.*\/)?(?:test|tests|pytest|run[-_]?tests?)(?:[-_.][\w.-]+)?\.(?:cmd|bat|ps1)\b/i,
    ],
  },
  {
    id: "lint",
    patterns: [
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:typecheck|type-check|check|lint|lint:[\w:-]+|fmt:check|format:check)\b/i,
      /^\btsc\b(?:\s|$)/i,
      /^\bgo\s+vet\b/i,
      /^\b(?:golangci-lint|staticcheck|revive|eslint|tslint|stylelint|biome|oxlint|ruff|flake8|mypy|pyright|pylint|shellcheck|yamllint|hadolint)\b/i,
      /^\bprettier\s+[^\n;|&]*--check\b/i,
      /^\bcargo\s+(?:clippy|check)\b/i,
      /^\bnode\s+--check\b/i,
      /^python\d*(?:\.\d+)?\s+-m\s+(?:json\.tool|py_compile|compileall)\b/i,
      /^\b(?:gofmt|rustfmt)\s+[^\n;|&]*(?:-l|--check)\b/i,
      /^(?:.*\/)?(?:lint|check|typecheck|type-check)(?:[-_][\w.-]+)?\.(?:cmd|bat|ps1)\b/i,
    ],
  },
  {
    id: "build",
    patterns: [
      /^\bgo\s+build\b/i,
      /^\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|build:[\w:-]+|compile|bundle)\b/i,
      /^\b(?:vite|webpack|esbuild|rollup|parcel|tsup|next|nuxt|astro)\s+build\b/i,
      /^\b(?:cargo|dotnet|swift|flutter|zig|bazel)\s+build\b/i,
      /^\b(?:mvn|mvnw|gradle|gradlew)\s+(?:[\w:-]+\s+)*(?:compile|build|assemble)\b/i,
      /^\b(?:cmake\s+--build|xcodebuild|msbuild|ninja)\b/i,
      /^(?:.*\/)?scripts\/(?:build|crossbuild|embed_webassets)[\w.-]*\b/i,
      /^(?:.*\/)?(?:build|compile|bundle)(?:[-_][\w.-]+)?\.(?:cmd|bat|ps1)\b/i,
    ],
  },
];

const MAKE_TARGETS = [
  ["test", /^(?:tests?|e2e|(?:unit|integration|e2e|check)[-_:]?tests?|tests?[-_:](?:unit|integration|e2e|all|fast|full|smoke|ci))$/i],
  ["lint", /^(?:lint|vet|check|fmt[-_:]?check|format[-_:]?check|type[-_:]?check)$/i],
  ["build", /^(?:build|compile|dist|all|binary|bundle)$/i],
];
const MAKE_VALUE_OPTIONS = new Set(["directory", "file", "makefile", "include-dir", "old-file", "assume-old", "what-if", "new-file", "assume-new", "eval"]);
const MAKE_OPTIONAL_NUMBERS = new Set(["jobs", "load-average", "max-load"]);
const MAKE_PREVIEW_OPTIONS = /^(?:just-print|dry-run|recon|question|touch|ignore-errors|help|version|eval)$/;

export function parseMakeArguments(args) {
  const targets = [];
  const directories = [];
  let customFile = "";
  let uncertain = false;
  let positional = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!positional && arg === "--") {
      positional = true;
    } else if (!positional && arg.startsWith("--")) {
      const [name, attached] = arg.slice(2).split(/=(.*)/s);
      if (MAKE_PREVIEW_OPTIONS.test(name)) uncertain = true;
      if (MAKE_VALUE_OPTIONS.has(name)) {
        const value = attached ?? args[++i];
        if (name === "directory" && value) directories.push(value);
        if (name === "file" || name === "makefile") customFile = value || "";
      } else if (MAKE_OPTIONAL_NUMBERS.has(name) && attached === undefined && /^\d+(?:\.\d+)?$/.test(args[i + 1] || "")) {
        i += 1;
      }
    } else if (!positional && /^-[^-]/.test(arg)) {
      for (let j = 1; j < arg.length; j += 1) {
        const option = arg[j];
        if (/[niqthvE]/.test(option)) uncertain = true;
        if (/[CfIoWE]/.test(option)) {
          const value = arg.slice(j + 1) || args[++i];
          if (option === "C" && value) directories.push(value);
          if (option === "f") customFile = value || "";
          break;
        }
        if (/[jl]/.test(option)) {
          if (/^\d+(?:\.\d+)?$/.test(arg.slice(j + 1))) break;
          if (j === arg.length - 1 && /^\d+(?:\.\d+)?$/.test(args[i + 1] || "")) i += 1;
        }
      }
    } else if (!/^[^=\s]+(?:[:+?!])?=/.test(arg)) {
      targets.push(arg);
    } else if (/^(?:MAKEFLAGS|MFLAGS|SHELL|\.SHELLFLAGS)\s*[+:?]?=/.test(arg)) {
      uncertain = true;
    }
  }
  return { targets, directories, customFile, uncertain };
}

const TOOL_PATTERNS = [
  ["go-test", /^go test(?: |$)/i],
  ["go-vet", /^go vet(?: |$)/i],
  ["typecheck", /^(?:(?:npm|pnpm|yarn|bun) (?:run )?)?(?:typecheck|type-check|tsc)(?: |$)/i],
  ["eslint", /^eslint(?: |$)/i],
  ["pytest", /^(?:py\.test|(?:python\d*(?:\.\d+)? -m )?pytest)(?: |$)/i],
  ["vitest", /^vitest(?: |$)/i],
  ["jest", /^jest(?: |$)/i],
  ["cargo-test", /^cargo test(?: |$)/i],
  ["acceptance", /^(?:python\d*(?:\.\d+)? )?(?:\S*\/)?acceptance(?:_m5)?\.py(?: |$)/i],
  ["npm-build", /^npm run build(?: |$)/i],
  ["npm-test", /^npm (?:run )?test(?: |$)/i],
];
const SCRIPT_LAUNCHERS = new Set(["python", "python2", "python3", "node", "sh", "bash", "zsh"]);
const PACKAGE_MANAGERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const TOOL_LAUNCHERS = new Set(["npx", "bunx"]);
const NON_EXECUTION_FLAGS = /^(?:--help|--version|--dry-run|--listTests|--list-tests|--collect-only|--list-only|--no-run|--passWithNoTests|--showConfig|--help-config)(?:=|$)/;
const FILTER_FLAGS = /^(?:--?(?:run|skip|short|k|grep|t|test-name-pattern|testNamePattern|filter|testPathPattern|testPathPatterns|tests|test|package|manifest-path|rootdir|workspace|directory|cwd|workdir|prefix|markexpr|ignore|ignore-glob|deselect|exclude|testPathIgnorePatterns|test-path-ignore-patterns)|-[wF])(?:=|$)/;
const EXCLUDE_FILTER_FLAGS = /^(?:--?(?:skip|ignore|ignore-glob|deselect|exclude|testPathIgnorePatterns|test-path-ignore-patterns))$/;
const NO_FILTER_VALUE = /^(?:-short|--short|--all-targets|--lib|--doc|--bins|--benches|--examples|--tests|--passWithNoTests)$/;
const POSITIONAL_OPTIONS_WITH_VALUE = /^(?:-c|-o|-p|-n|-j|-r|-C|--config|--project|--target|--features|--profile|--maxWorkers|--reporter|--pool|--color|--timeout|--jobs|--log-cli-level|--cov-report|-count|--count|-timeout|-tags|--tags|-parallel|--parallel|-cpu|--cpu|-coverprofile|--coverprofile|-covermode|--covermode|-coverpkg|--coverpkg|-vet|--vet|-gcflags|--gcflags|-ldflags|--ldflags|-asmflags|--asmflags|-exec|--exec|-benchtime|--benchtime|-fuzztime|--fuzztime|-blockprofile|--blockprofile|-cpuprofile|--cpuprofile|-memprofile|--memprofile|-mutexprofile|--mutexprofile|-trace|--trace|-outputdir|--outputdir)$/;

function executableArgv(argv) {
  if (TOOL_LAUNCHERS.has(commandName(argv[0]))) {
    const start = argv.findIndex((arg, i) => i > 0 && !arg.startsWith("-"));
    return start < 0 ? [] : argv.slice(start);
  }
  if (commandName(argv[0]) === "pnpm" && argv[1] === "exec") return argv.slice(2);
  return argv;
}

export function scopeWords(text) {
  const words = String(text ?? "").toLowerCase().match(/[a-z0-9_./:@-]+/g) || [];
  return [...new Set(words.map(word => word.replace(/^\.\//, "").replace(/[.:]+$/, "")).filter(Boolean))];
}

function stripPackageManagerOptions(args) {
  const valueFlags = new Set(["-w", "--workspace", "--prefix", "-C", "--cwd", "--dir", "--filter", "-F"]);
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--" || !arg.startsWith("-")) break;
    const [flag, attached] = arg.split(/=(.*)/s);
    if (valueFlags.has(flag) && attached === undefined) i += 2;
    else i += 1;
  }
  return args.slice(i);
}

function normalizeMatchPath(value) {
  return String(value ?? "").replace(/\\/g, "/");
}

function detectScope(name, args, categories, make, effectiveCwd, repoRoot) {
  const targets = [];
  const excluded = new Set();
  const argsAfter = (names) => args.slice(args.findIndex(arg => names.includes(arg)) + 1);
  const isTest = categories.includes("test") || categories.includes("verify") && ["playwright", "cypress"].includes(name);
  if (make) {
    targets.push(...make.directories);
    if (make.customFile) targets.push(make.customFile);
    if (make.targets.some(target => /(?:unit|integration|e2e|fast|smoke)/i.test(target))) targets.push(...make.targets);
  } else if (isTest) {
    let operands = args;
    const effectiveTool = /^python\d*(?:\.\d+)?$/.test(name) && args[0] === "-m"
      ? String(args[1] || "").toLowerCase()
      : (PACKAGE_MANAGERS.has(name) && args.includes("vitest") ? "vitest" : name);
    if (name === "go" || name === "cargo" || ["dotnet", "flutter", "swift", "playwright", "cypress"].includes(name)) operands = argsAfter(["test", "run"]);
    else if (name === "vitest") operands = args[0] === "run" || args[0] === "watch" ? args.slice(1) : args;
    else if (name === "node") operands = args.filter(arg => arg !== "--test");
    else if (/^python\d*(?:\.\d+)?$/.test(name)) operands = args[0] === "-m" ? args.slice(2) : args;
    else if (PACKAGE_MANAGERS.has(name)) {
      const pmRest = stripPackageManagerOptions(args);
      const subIdx = pmRest.findIndex(arg => arg === "test" || arg === "vitest" || arg === "jest" || /^test:/.test(arg));
      operands = subIdx >= 0 ? pmRest.slice(subIdx + 1) : [];
    }
    else if (["mvn", "mvnw", "gradle", "gradlew", "mix", "zig"].includes(name)) operands = argsAfter(["test"]);

    let broadGo = false;
    for (let i = 0; i < operands.length; i += 1) {
      const arg = operands[i];
      if (arg === "--") continue;
      const [flag, value] = arg.split(/=(.*)/s);
      const isVitestFullRun = effectiveTool === "vitest" && flag === "--run" && value === undefined;
      const isCargoFullWorkspace = name === "cargo" && flag === "--workspace" && value === undefined;
      const isNpmAllWorkspaces = PACKAGE_MANAGERS.has(name) && flag === "--workspaces" && value === undefined;
      const isPytestMarker = (effectiveTool === "pytest" || effectiveTool === "py.test") && flag === "-m";
      const isCargoPackage = name === "cargo" && flag === "-p";
      if (isVitestFullRun || isCargoFullWorkspace || isNpmAllWorkspaces) {
        continue;
      }
      if ((FILTER_FLAGS.test(flag) || isPytestMarker || isCargoPackage) && (flag !== "--test" || name === "cargo")) {
        const target = value ?? (!NO_FILTER_VALUE.test(flag) && operands[i + 1] && !operands[i + 1].startsWith("-") ? operands[++i] : flag);
        targets.push(target);
        if (EXCLUDE_FILTER_FLAGS.test(flag) || /\bnot\b/i.test(target)) excluded.add(target);
      } else if (NO_FILTER_VALUE.test(flag) || flag === "-Dtest") {
        targets.push(value ?? flag);
      } else if (POSITIONAL_OPTIONS_WITH_VALUE.test(flag) || flag === "-m" || (flag === "--test-threads" && name === "cargo")) {
        if (value === undefined) i += 1;
      } else if (arg === "./..." || arg === "...") {
        broadGo = true;
      } else if (!arg.startsWith("-") && arg !== "." && arg !== "./") {
        targets.push(arg);
      }
    }
    if (name === "go" && !broadGo && !targets.length) targets.push("当前 Go 包");
    if (PACKAGE_MANAGERS.has(name)) {
      for (let i = 0; i < args.length; i += 1) {
        const arg = args[i];
        if (arg === "--") break;
        if (/^test:/.test(arg)) targets.push(arg);
        if (/^(?:--workspace|-w|--filter|-F|--prefix|-C|--cwd|--dir)(?:=|$)/.test(arg)) {
          const target = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : args[++i];
          if (target && target !== "." && target !== "./") targets.push(target);
        }
      }
    }
  } else if (name === "go" && ["build", "vet"].includes(args[0])) {
    const packages = args.slice(1).filter(arg => !arg.startsWith("-"));
    if (!packages.includes("./...") && !packages.includes("...")) targets.push(...(packages.length ? packages : ["当前 Go 包"]));
  }
  if (repoRoot && effectiveCwd && effectiveCwd !== repoRoot) targets.push(effectiveCwd);
  const scopeTargets = [...new Set(targets.filter(Boolean))];
  return { scope: scopeTargets.length ? "targeted" : "full", scopeTargets, scopeKeys: scopeTargets.filter(target => !excluded.has(target)).flatMap(target => {
    const words = scopeWords(target);
    const basename = target.split(/[\\/]/).at(-1);
    return [...new Set([...words, ...scopeWords(basename)])];
  }) };
}

function classifySegment(segment, repoRoot) {
  const argv = executableArgv(segment.argv);
  const name = commandName(argv[0]);
  const args = argv.slice(1);
  const make = name === "make" || name === "gmake" ? parseMakeArguments(args) : null;
  let categories = [];
  if (make) {
    categories = make.targets.length
      ? MAKE_TARGETS.filter(([, pattern]) => make.targets.some(target => pattern.test(target))).map(([id]) => id)
      : ["build"];
  } else if (name) {
    const invocation = [name, ...(PACKAGE_MANAGERS.has(name) ? stripPackageManagerOptions(args) : args)].map(normalizeMatchPath).join(" ");
    // Match the tool itself or a script passed to a known interpreter, never text printed by another command.
    const leading = PACKAGE_MANAGERS.has(name) || SCRIPT_LAUNCHERS.has(name) || /^python\d*(?:\.\d+)?$/.test(name) || ["go", "cargo", "mvn", "mvnw", "gradle", "gradlew", "docker", "gh", "helm", "cmake", "bazel", "dotnet", "flutter", "swift", "mix", "zig", "twine", "plugin-release", "playwright", "cypress"].includes(name);
    const direct = normalizeMatchPath(argv[0]).replace(/^\.\//, "");
    categories = CATEGORY_RULES.filter(rule => rule.patterns.some(pattern => pattern.test(leading ? invocation : direct))).map(rule => rule.id);
    if (/^(?:python\d*(?:\.\d+)?|sh|bash|zsh|node)$/.test(name) && args[0] && !args[0].startsWith("-")) {
      const scriptPath = normalizeMatchPath(args[0]);
      for (const rule of CATEGORY_RULES) {
        if (!categories.includes(rule.id) && rule.patterns.some(pattern => pattern.test(scriptPath))) categories.push(rule.id);
      }
      if (["sh", "bash", "zsh"].includes(name) && /(?:^|\/)build[\w.-]*\.sh$/i.test(scriptPath) && !categories.includes("build")) categories.push("build");
    }
  }
  const normalized = [name, ...args].map(normalizeMatchPath).join(" ");
  const toolIds = TOOL_PATTERNS.filter(([, re]) => re.test(normalized) || re.test(argv.map(normalizeMatchPath).join(" "))).map(([id]) => id);
  const scope = detectScope(name, args, categories, make, segment.cwd, repoRoot);
  const makeCwd = make?.directories.reduce(resolveCwd, segment.cwd) ?? segment.cwd;
  const outsideRepo = Boolean(repoRoot && (!makeCwd || makeCwd !== repoRoot && !makeCwd.startsWith(repoRoot.endsWith("/") ? repoRoot : `${repoRoot}/`)));
  const skipsExecution = argv.some((arg, i) => i > 0 && (NON_EXECUTION_FLAGS.test(arg)
    || name === "go" && args[0] === "test" && /^(?:-c|-list|-test\.list)(?:=|$)/.test(arg)
    || /^-run=\^\$$/.test(arg) || arg === "-run" && argv[i + 1] === "^$"
    || toolIds.includes("pytest") && /^(?:--setup-plan|--setup-only|--fixtures|--markers)(?:=|$)/.test(arg)));
  const uncertain = make?.uncertain || skipsExecution;
  const attribution = uncertain && segment.exitAttribution === "direct"
    ? { exitAttribution: "uncertain", exitReason: "命令选项可能只预览、列出或跳过实际验证", failureAttributable: false }
    : {};
  const independentTargets = make?.targets.filter(target => MAKE_TARGETS.some(([, pattern]) => pattern.test(target))) || [];
  return { ...segment, ...attribution, ...scope, cwd: makeCwd, outsideRepo, categories, toolIds,
    failureAttributable: Object.hasOwn(attribution, "failureAttributable") ? false : segment.failureAttributable && independentTargets.length <= 1,
    targets: make?.targets || [],
  };
}

export function classifyCommand(command, { cwd = "", repoRoot = "" } = {}) {
  repoRoot = normalizeCwd(repoRoot);
  const attribution = analyzeShellExitAttribution(command, { cwd: cwd || repoRoot });
  const segments = attribution.segments.map(segment => classifySegment(segment, repoRoot));
  const verification = segments.filter(segment => segment.categories.length);
  const categories = ["verify", "test", "build", "lint"].filter(category => verification.some(segment => segment.categories.includes(category)));
  const targets = [...new Set(verification.flatMap(segment => segment.targets))];
  const scopeTargets = [...new Set(verification.flatMap(segment => segment.scopeTargets))];
  const uncertain = (verification.length ? verification : segments).find(segment => segment.exitAttribution !== "direct");
  return {
    primary: categories[0] || "other",
    categories: categories.length ? categories : ["other"],
    targets,
    scope: scopeTargets.length ? "targeted" : "full",
    scopeTargets,
    segments: verification,
    exitAttribution: uncertain?.exitAttribution || (verification.some(segment => segment.exitAttribution === "direct") ? "direct" : attribution.exitAttribution),
    exitReason: uncertain?.exitReason || "",
  };
}

export function prepareCommand(command, repoRoot = "", analysis = classifyCommand(command.command, { cwd: command.cwd, repoRoot })) {
  const verification = analysis.categories.some(category => VERIFICATION_CATEGORIES.has(category));
  const verdict = command.receiptVerdict ?? command.verdict ?? (Number.isInteger(command.exitCode) ? (command.exitCode === 0 ? "passed" : "failed") : "unknown");
  const hasAttributedResult = analysis.segments.some(segment => segment.exitAttribution === "direct"
    && (verdict !== "failed" || segment.failureAttributable || command.exitCode == null));
  const verificationPassed = verdict === "passed" && command.exitCode === 0 && command.exitSource === "field";
  const noTestsRan = verification && Boolean(command.noTestsRan);
  const displayVerdict = verification && verdict !== "running" && (!hasAttributedResult || verdict === "passed" && (!verificationPassed || noTestsRan || analysis.exitAttribution !== "direct")) ? "unknown" : verdict;
  return {
    ...command,
    category: analysis.primary,
    categories: analysis.categories,
    isVerification: verification,
    verdict: displayVerdict,
    receiptVerdict: verdict,
    targets: analysis.targets,
    scope: analysis.scope,
    scopeTargets: analysis.scopeTargets,
    exitAttribution: analysis.exitAttribution,
    noTestsRan,
    exitReason: (noTestsRan ? "输出显示没有执行任何测试" : analysis.exitReason) || (verification && displayVerdict === "unknown" && verdict === "failed"
      ? "外层退出失败，无法判断哪条命令先失败" : ""),
    segments: analysis.segments,
  };
}
