// 定时任务插件 · 预装，默认关闭
//
// 本文件保持单文件 ESM，供宿主通过 blob URL 直接导入；纯函数同时导出供 Node 单元测试使用。
// 全程使用 createElement / createElementNS / textContent 构建 DOM 与 SVG，兼容 Trusted Types。

const PLUGIN_ID = "kimicode-plus.scheduler";

const SCHEDULER_ICON = "M12 6v6l4 2m6-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z";

const READONLY_TEMPLATES = [
  {
    id: "daily-diff",
    label: "每日代码变更摘要",
    name: "每日代码变更摘要",
    prompt: "只读分析当前仓库最近 24 小时内的代码与提交变更（如 git log / git diff），总结核心改动、潜在风险与未覆盖测试，不要修改任何文件。",
  },
  {
    id: "todo-fixme",
    label: "TODO 与 FIXME 汇总",
    name: "TODO 与 FIXME 汇总",
    prompt: "只读扫描项目中的 TODO、FIXME 与待办注释，按模块和紧急程度汇总列表并指出位置，不要修改代码。",
  },
  {
    id: "deps-audit",
    label: "依赖更新与安全公告检查",
    name: "依赖更新与安全公告检查",
    prompt: "只读检查项目依赖清单与锁文件（如 package.json、go.mod 等），列出可疑安全风险、过期依赖及升级建议，不要直接修改依赖配置。",
  },
  {
    id: "test-patrol",
    label: "测试失败巡检",
    name: "测试失败巡检",
    prompt: "只读检查项目测试状态与近期失败用例，定位可能原因与相关文件，不要改动源码。",
  },
];

const PERMISSION_MODES = [
  { value: "manual", label: "始终询问", note: "工具执行与文件修改前需人工批准" },
  { value: "auto", label: "完全自动", note: "工具执行与文件修改无需逐项批准。运行前会检查 Git 工作区。" },
  { value: "yolo", label: "必要时询问", note: "常规操作自动执行，需要批准时会暂停。运行前会检查 Git 工作区。" },
];

function getPermissionMode(permissionMode) {
  return PERMISSION_MODES.find(item => item.value === permissionMode) || null;
}

function requiresWorkspaceProtection(permissionMode) {
  return permissionMode === "auto" || permissionMode === "yolo";
}

function permissionModeBadgeText(permissionMode, allowDirty = false) {
  if (!requiresWorkspaceProtection(permissionMode)) return "";
  const label = getPermissionMode(permissionMode)?.label || permissionMode;
  return allowDirty ? `${label}·允许脏工作区` : label;
}

const RUN_STATUS_LABELS = {
  queued: "排队中",
  running: "运行中",
  completed: "已完成",
  failed: "失败",
  awaiting_approval: "等待批准",
  skipped: "已跳过",
};

const FAILURE_KIND_LABELS = {
  preflight_failed: "校验失败",
  quota_insufficient: "额度不足",
  concurrency_limit: "并发上限",
  timeout: "运行超时",
  max_turns: "超过最大回合",
  overlap: "重叠跳过",
  missed: "错过跳过",
  busy_timeout: "忙碌超时",
  cancelled: "已取消",
  execution_failed: "执行失败",
};

const PROMPT_VARIABLES = [
  { token: "{{date}}", label: "当前日期", hint: "YYYY-MM-DD" },
  { token: "{{time}}", label: "当前时间", hint: "HH:MM" },
  { token: "{{last_run_at}}", label: "上次运行时间", hint: "YYYY-MM-DD HH:MM 或暂无" },
  { token: "{{last_run_summary}}", label: "上次运行摘要", hint: "上次结果摘要或暂无" },
];

const TRIGGER_LABELS = {
  scheduled: "定时",
  catchup: "补跑",
  manual: "手动",
};


const WEEKDAY_ITEMS = [
  { value: 1, short: "一", label: "周一" },
  { value: 2, short: "二", label: "周二" },
  { value: 3, short: "三", label: "周三" },
  { value: 4, short: "四", label: "周四" },
  { value: 5, short: "五", label: "周五" },
  { value: 6, short: "六", label: "周六" },
  { value: 0, short: "日", label: "周日" },
];

const SCHEDULE_TABS = [
  { value: "daily", label: "每天" },
  { value: "weekly", label: "每周" },
  { value: "times", label: "每日多时点" },
  { value: "interval", label: "固定间隔" },
  { value: "once", label: "单次执行" },
];

const LEGACY_SCHEDULE_LABELS = {
  hourly: "每小时",
  weekdays: "工作日",
  monthly: "每月",
};

const QUICK_TIMES = ["08:30", "09:00", "12:00", "18:00", "22:00"];
const QUICK_MULTI_TIMES = ["08:30", "12:00", "14:00", "18:00", "21:00"];
const INTERVAL_PRESETS = [
  { label: "15 分钟", value: 15, unit: "minutes" },
  { label: "30 分钟", value: 30, unit: "minutes" },
  { label: "1 小时", value: 1, unit: "hours" },
  { label: "2 小时", value: 2, unit: "hours" },
  { label: "6 小时", value: 6, unit: "hours" },
];

function formatModelOptionLabel(model) {
  if (!model) return "";
  const parts = [model.name || model.id];
  if (model.provider) parts.push(model.provider);
  const caps = Array.isArray(model.capabilities) ? model.capabilities : [];
  const capLabels = [];
  if (caps.includes("image_in")) capLabels.push("图片");
  if (caps.includes("video_in")) capLabels.push("视频");
  if (caps.includes("thinking") || caps.includes("always_thinking") || model.adaptive_thinking) capLabels.push("思考");
  if (capLabels.length > 0) parts.push(capLabels.join("/"));
  return parts.join(" · ");
}

function effortOptionsForModel(model) {
  if (!model) return [];
  const efforts = Array.isArray(model.support_efforts) ? model.support_efforts.filter(Boolean) : [];
  const caps = Array.isArray(model.capabilities) ? model.capabilities : [];
  const supportsThinking = efforts.length > 0 || caps.includes("thinking") || caps.includes("always_thinking") || model.adaptive_thinking === true;
  if (!supportsThinking) return [];
  const out = [{ value: "", label: "跟随默认" }];
  if (!caps.includes("always_thinking")) {
    out.push({ value: "off", label: "关闭思考 (off)" });
    if (efforts.length === 0) {
      out.push({ value: "on", label: "开启思考 (on)" });
    }
  }
  for (const effort of efforts) {
    out.push({ value: effort, label: effort });
  }
  return out;
}

function keepAliveStatusText(task) {
  if (!task || task.mode !== "bound_session") return "";
  if (typeof task.sessionIdleMinutes !== "number" || Number.isNaN(task.sessionIdleMinutes)) {
    return "尚无主代理请求记录";
  }
  const mins = Math.max(0, Math.round(task.sessionIdleMinutes));
  const base = `距上次请求 ${mins} 分钟`;
  if (typeof task.keepAliveMinutes === "number" && task.keepAliveMinutes > 0) {
    const windowNote = task.withinKeepAlive
      ? `仍在用户设置的 ${task.keepAliveMinutes} 分钟保活窗口内`
      : `已超过用户设置的 ${task.keepAliveMinutes} 分钟保活窗口`;
    return `${base} · ${windowNote}`;
  }
  return base;
}

function hasPromptVariables(template) {
  return /\{\{(date|time|last_run_at|last_run_summary)\}\}/.test(String(template || ""));
}

function previewPromptTemplate(template, context = {}) {
  const source = String(template || "");
  if (!source) return "";
  const now = context.now instanceof Date && !Number.isNaN(context.now.getTime()) ? context.now : new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  let lastRunAtText = "暂无";
  const rawLastAt = typeof context.lastRunAt === "string" ? context.lastRunAt.trim() : "";
  if (rawLastAt) {
    const parsed = new Date(rawLastAt);
    if (!Number.isNaN(parsed.getTime())) {
      lastRunAtText = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")} ${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
    } else {
      lastRunAtText = rawLastAt;
    }
  }
  const rawSummary = typeof context.lastRunSummary === "string" ? context.lastRunSummary.trim() : "";
  const values = {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${min}`,
    last_run_at: lastRunAtText,
    last_run_summary: rawSummary || "暂无",
  };
  return source.replace(/\{\{(date|time|last_run_at|last_run_summary)\}\}/g, (_, key) => values[key]);
}

function localDateOffset(days = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function normalizeClock(value, fallback = "09:00") {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(value || "").trim());
  if (!match) return fallback;
  const hh = Math.max(0, Math.min(23, Number.parseInt(match[1], 10)));
  const mm = Math.max(0, Math.min(59, Number.parseInt(match[2], 10)));
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function parseTimesList(timesOrText) {
  const rawItems = Array.isArray(timesOrText)
    ? timesOrText
    : String(timesOrText || "").split(/[,，\s]+/);
  const seen = new Set();
  const valid = [];
  for (const item of rawItems) {
    const trimmed = String(item || "").trim();
    if (!trimmed) continue;
    const match = /^(\d{1,2}):(\d{1,2})$/.exec(trimmed);
    if (!match) continue;
    const hh = Number.parseInt(match[1], 10);
    const mm = Number.parseInt(match[2], 10);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) continue;
    const norm = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    if (!seen.has(norm)) {
      seen.add(norm);
      valid.push(norm);
    }
  }
  valid.sort();
  return valid;
}

function resolveDefaultCwd(prefillCwd, sessions = [], targetSessionId = "", activeSessionId = "") {
  const explicit = typeof prefillCwd === "string" ? prefillCwd.trim() : "";
  if (explicit) return explicit;
  const list = Array.isArray(sessions) ? sessions : [];
  if (list.length === 0) return "";
  const preferredId = targetSessionId || activeSessionId || "";
  if (preferredId) {
    const matched = list.find(s => s && s.id === preferredId && typeof s.cwd === "string" && s.cwd.trim());
    if (matched) return matched.cwd.trim();
  }
  const firstWithCwd = list.find(s => s && typeof s.cwd === "string" && s.cwd.trim());
  return firstWithCwd ? firstWithCwd.cwd.trim() : "";
}

function formatWeekdaysText(weekdays) {
  const selected = new Set(Array.isArray(weekdays) ? weekdays : []);
  const ordered = WEEKDAY_ITEMS.filter(item => selected.has(item.value));
  return ordered.map(item => item.label);
}

function formatSchedulePreview(draft = {}) {
  const kind = draft.scheduleKind || "daily";
  const clock = normalizeClock(draft.time, "09:00");
  let core = "";
  switch (kind) {
    case "once": {
      const dateStr = String(draft.date || "").trim() || "未选日期";
      return `执行计划：${dateStr} ${clock} 单次运行，执行后自动停用`;
    }
    case "daily":
      core = `每天 ${clock} 自动运行`;
      break;
    case "weekdays":
      core = `每个工作日（周一至周五）${clock} 自动运行`;
      break;
    case "hourly": {
      const min = Math.max(0, Math.min(59, Number.parseInt(String(draft.minute ?? 0), 10) || 0));
      core = `每小时第 ${String(min).padStart(2, "0")} 分自动运行`;
      break;
    }
    case "weekly": {
      const names = formatWeekdaysText(draft.weekdays);
      if (names.length === 0) {
        core = `每周（请选择至少一天）${clock} 自动运行`;
      } else if (names.length === 7) {
        core = `每天（周一至周日）${clock} 自动运行`;
      } else {
        core = `每${names.join("、")} ${clock} 自动运行`;
      }
      break;
    }
    case "monthly": {
      const days = String(draft.daysText || "")
        .split(/[,，\s]+/)
        .map(item => Number.parseInt(item, 10))
        .filter(n => Number.isFinite(n) && n >= 1 && n <= 31);
      const parts = days.map(d => `${d} 日`);
      if (draft.lastDay) parts.push("最后一天");
      core = `每月 ${parts.length ? parts.join("、") : "指定日期"} ${clock} 自动运行`;
      break;
    }
    case "interval": {
      const val = Math.max(1, Number.parseInt(String(draft.intervalValue || 1), 10) || 1);
      const unit = draft.intervalUnit === "hours" ? "小时" : "分钟";
      let note = "";
      if (draft.intervalUnit !== "hours" && val >= 60 && val % 60 === 0) {
        note = `（每 ${val / 60} 小时）`;
      }
      if (draft.testMode) {
        note += "（测试模式）";
      }
      core = `每隔 ${val} ${unit}自动运行${note}`;
      break;
    }
    case "times": {
      const times = parseTimesList(Array.isArray(draft.times) ? draft.times : draft.timesText);
      const names = formatWeekdaysText(draft.weekdays);
      const prefix = names.length === 0 || names.length === 7 ? "每天" : `每${names.join("、")}`;
      if (times.length === 0) {
        core = `${prefix}多时点（请添加至少一个执行时间）`;
      } else {
        core = `${prefix} ${times.join("、")} 自动运行`;
      }
      break;
    }
    default:
      core = `${kind} 自动运行`;
  }

  const startDate = String(draft.startDate || "").trim();
  const endDate = String(draft.endDate || "").trim();
  let validity = "立即生效，长期持续有效";
  if (startDate && endDate) {
    validity = `${startDate} 至 ${endDate} 生效`;
  } else if (startDate) {
    validity = `${startDate} 起生效，长期有效`;
  } else if (endDate) {
    validity = `立即生效，至 ${endDate} 止`;
  }
  return `执行计划：${core} · ${validity}`;
}

function defaultDraft(prefill = {}) {
  const scheduleKind = prefill.schedule?.kind || "daily";
  const hasExplicitWeekdays = Array.isArray(prefill.schedule?.weekdays);
  const weekdaysAutoDefault = !hasExplicitWeekdays && scheduleKind === "weekly";
  const initialTimes = Array.isArray(prefill.schedule?.times) && prefill.schedule.times.length
    ? parseTimesList(prefill.schedule.times)
    : ["09:00", "18:00"];
  return {
    id: prefill.id || "",
    name: prefill.name || "",
    prompt: prefill.prompt || "",
    cwd: prefill.cwd || "",
    mode: prefill.mode || (prefill.sessionId ? "bound_session" : "new_session"),
    sessionId: prefill.sessionId || "",
    model: prefill.model || "",
    effort: prefill.effort || "",
    permissionMode: prefill.permissionMode || "manual",
    missedPolicy: prefill.missedPolicy || "catchup",
    archiveOnRead: prefill.archiveOnRead !== undefined
      ? Boolean(prefill.archiveOnRead)
      : (prefill.mode || (prefill.sessionId ? "bound_session" : "new_session")) === "new_session",
    timeoutMinutes: typeof prefill.timeoutMinutes === "number" && prefill.timeoutMinutes >= 1
      ? Math.round(prefill.timeoutMinutes)
      : 30,
    maxTurns: typeof prefill.maxTurns === "number" && prefill.maxTurns >= 0
      ? Math.round(prefill.maxTurns)
      : 0,
    confirmDirtyYolo: Boolean(prefill.allowDirtyYolo),
    lastRunAt: prefill.lastRunAt || "",
    lastSummary: prefill.lastSummary || "",
    enabled: prefill.enabled !== undefined ? Boolean(prefill.enabled) : true,
    scheduleKind,
    date: prefill.schedule?.date || localDateOffset(0),
    time: normalizeClock(prefill.schedule?.time, "09:00"),
    minute: typeof prefill.schedule?.minute === "number" ? prefill.schedule.minute : 0,
    weekdays: hasExplicitWeekdays
      ? [...prefill.schedule.weekdays]
      : weekdaysAutoDefault
        ? [1]
        : [],
    weekdaysAutoDefault,
    daysText: Array.isArray(prefill.schedule?.daysOfMonth) && prefill.schedule.daysOfMonth.length
      ? prefill.schedule.daysOfMonth.join(",")
      : "1",
    lastDay: Boolean(prefill.schedule?.lastDay),
    intervalValue: prefill.schedule?.intervalValue || 30,
    intervalUnit: prefill.schedule?.intervalUnit || "minutes",
    testMode: Boolean(prefill.schedule?.testMode),
    timesText: (initialTimes.length ? initialTimes : ["09:00", "18:00"]).join(", "),
    startDate: prefill.schedule?.startDate || "",
    endDate: prefill.schedule?.endDate || "",
  };
}

function switchScheduleKind(draft, nextKind) {
  draft.scheduleKind = nextKind;
  if (nextKind === "weekly") {
    if (!Array.isArray(draft.weekdays) || draft.weekdays.length === 0) {
      draft.weekdays = [1];
      draft.weekdaysAutoDefault = true;
    }
  } else if (draft.weekdaysAutoDefault) {
    draft.weekdays = [];
    draft.weekdaysAutoDefault = false;
  }
  return draft;
}

function buildScheduleRule(draft) {
  const rule = { kind: draft.scheduleKind || "daily" };
  if (rule.kind !== "once") {
    if (draft.startDate) rule.startDate = String(draft.startDate).trim();
    if (draft.endDate) rule.endDate = String(draft.endDate).trim();
  }
  switch (rule.kind) {
    case "once":
      rule.date = String(draft.date || "").trim();
      rule.time = normalizeClock(draft.time, "09:00");
      break;
    case "hourly":
      rule.minute = Math.max(0, Math.min(59, Number.parseInt(String(draft.minute ?? 0), 10) || 0));
      break;
    case "daily":
    case "weekdays":
      rule.time = normalizeClock(draft.time, "09:00");
      break;
    case "weekly":
      rule.time = normalizeClock(draft.time, "09:00");
      rule.weekdays = Array.isArray(draft.weekdays) ? [...draft.weekdays] : [];
      break;
    case "monthly": {
      rule.time = normalizeClock(draft.time, "09:00");
      const rawDays = String(draft.daysText || "")
        .split(/[,，\s]+/)
        .map(item => Number.parseInt(item, 10))
        .filter(n => Number.isFinite(n) && n >= 1 && n <= 31);
      rule.daysOfMonth = rawDays;
      rule.lastDay = Boolean(draft.lastDay);
      break;
    }
    case "interval":
      rule.intervalValue = Math.max(1, Number.parseInt(String(draft.intervalValue || 1), 10) || 1);
      rule.intervalUnit = draft.intervalUnit === "hours" ? "hours" : "minutes";
      rule.testMode = Boolean(draft.testMode);
      break;
    case "times": {
      const source = Array.isArray(draft.times) ? draft.times : draft.timesText;
      const parsed = parseTimesList(source);
      if (parsed.length > 0) {
        rule.times = parsed;
      } else {
        rule.times = String(draft.timesText || "")
          .split(/[,，\s]+/)
          .map(item => item.trim())
          .filter(Boolean);
      }
      if (Array.isArray(draft.weekdays) && draft.weekdays.length > 0) {
        rule.weekdays = [...draft.weekdays];
      }
      break;
    }
  }
  return rule;
}

export { PLUGIN_ID, SCHEDULER_ICON, READONLY_TEMPLATES, PERMISSION_MODES, getPermissionMode, requiresWorkspaceProtection, permissionModeBadgeText, RUN_STATUS_LABELS, FAILURE_KIND_LABELS, PROMPT_VARIABLES, TRIGGER_LABELS, WEEKDAY_ITEMS, SCHEDULE_TABS, LEGACY_SCHEDULE_LABELS, QUICK_TIMES, QUICK_MULTI_TIMES, INTERVAL_PRESETS, formatModelOptionLabel, effortOptionsForModel, keepAliveStatusText, hasPromptVariables, previewPromptTemplate, localDateOffset, normalizeClock, parseTimesList, resolveDefaultCwd, formatSchedulePreview, defaultDraft, switchScheduleKind, buildScheduleRule };
