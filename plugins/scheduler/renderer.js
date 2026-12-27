/* 由 plugins/scheduler-src/build/bundle.mjs 生成 */

// plugins/scheduler-src/src/model/schedule-rule.js
var PLUGIN_ID = "kimicode-plus.scheduler";
var SCHEDULER_ICON = "M12 6v6l4 2m6-2a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z";
var READONLY_TEMPLATES = [
  {
    id: "daily-diff",
    label: "每日代码变更摘要",
    name: "每日代码变更摘要",
    prompt: "只读分析当前仓库最近 24 小时内的代码与提交变更（如 git log / git diff），总结核心改动、潜在风险与未覆盖测试，不要修改任何文件。"
  },
  {
    id: "todo-fixme",
    label: "TODO 与 FIXME 汇总",
    name: "TODO 与 FIXME 汇总",
    prompt: "只读扫描项目中的 TODO、FIXME 与待办注释，按模块和紧急程度汇总列表并指出位置，不要修改代码。"
  },
  {
    id: "deps-audit",
    label: "依赖更新与安全公告检查",
    name: "依赖更新与安全公告检查",
    prompt: "只读检查项目依赖清单与锁文件（如 package.json、go.mod 等），列出可疑安全风险、过期依赖及升级建议，不要直接修改依赖配置。"
  },
  {
    id: "test-patrol",
    label: "测试失败巡检",
    name: "测试失败巡检",
    prompt: "只读检查项目测试状态与近期失败用例，定位可能原因与相关文件，不要改动源码。"
  }
];
var PERMISSION_MODES = [
  { value: "manual", label: "始终询问", note: "工具执行与文件修改前需人工批准" },
  { value: "auto", label: "完全自动", note: "工具执行与文件修改无需逐项批准。运行前会检查 Git 工作区。" },
  { value: "yolo", label: "必要时询问", note: "常规操作自动执行，需要批准时会暂停。运行前会检查 Git 工作区。" }
];
function getPermissionMode(permissionMode) {
  return PERMISSION_MODES.find((item) => item.value === permissionMode) || null;
}
function requiresWorkspaceProtection(permissionMode) {
  return permissionMode === "auto" || permissionMode === "yolo";
}
function permissionModeBadgeText(permissionMode, allowDirty = false) {
  if (!requiresWorkspaceProtection(permissionMode)) return "";
  const label = getPermissionMode(permissionMode)?.label || permissionMode;
  return allowDirty ? `${label}·允许脏工作区` : label;
}
var RUN_STATUS_LABELS = {
  queued: "排队中",
  running: "运行中",
  completed: "已完成",
  failed: "失败",
  awaiting_approval: "等待批准",
  skipped: "已跳过"
};
var FAILURE_KIND_LABELS = {
  preflight_failed: "校验失败",
  quota_insufficient: "额度不足",
  concurrency_limit: "并发上限",
  timeout: "运行超时",
  max_turns: "超过最大回合",
  overlap: "重叠跳过",
  missed: "错过跳过",
  busy_timeout: "忙碌超时",
  cancelled: "已取消",
  execution_failed: "执行失败"
};
var PROMPT_VARIABLES = [
  { token: "{{date}}", label: "当前日期", hint: "YYYY-MM-DD" },
  { token: "{{time}}", label: "当前时间", hint: "HH:MM" },
  { token: "{{last_run_at}}", label: "上次运行时间", hint: "YYYY-MM-DD HH:MM 或暂无" },
  { token: "{{last_run_summary}}", label: "上次运行摘要", hint: "上次结果摘要或暂无" }
];
var TRIGGER_LABELS = {
  scheduled: "定时",
  catchup: "补跑",
  manual: "手动"
};
var WEEKDAY_ITEMS = [
  { value: 1, short: "一", label: "周一" },
  { value: 2, short: "二", label: "周二" },
  { value: 3, short: "三", label: "周三" },
  { value: 4, short: "四", label: "周四" },
  { value: 5, short: "五", label: "周五" },
  { value: 6, short: "六", label: "周六" },
  { value: 0, short: "日", label: "周日" }
];
var SCHEDULE_TABS = [
  { value: "daily", label: "每天" },
  { value: "weekly", label: "每周" },
  { value: "times", label: "每日多时点" },
  { value: "interval", label: "固定间隔" },
  { value: "once", label: "单次执行" }
];
var LEGACY_SCHEDULE_LABELS = {
  hourly: "每小时",
  weekdays: "工作日",
  monthly: "每月"
};
var QUICK_TIMES = ["08:30", "09:00", "12:00", "18:00", "22:00"];
var QUICK_MULTI_TIMES = ["08:30", "12:00", "14:00", "18:00", "21:00"];
var INTERVAL_PRESETS = [
  { label: "15 分钟", value: 15, unit: "minutes" },
  { label: "30 分钟", value: 30, unit: "minutes" },
  { label: "1 小时", value: 1, unit: "hours" },
  { label: "2 小时", value: 2, unit: "hours" },
  { label: "6 小时", value: 6, unit: "hours" }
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
    const windowNote = task.withinKeepAlive ? `仍在用户设置的 ${task.keepAliveMinutes} 分钟保活窗口内` : `已超过用户设置的 ${task.keepAliveMinutes} 分钟保活窗口`;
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
  const now = context.now instanceof Date && !Number.isNaN(context.now.getTime()) ? context.now : /* @__PURE__ */ new Date();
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
    last_run_summary: rawSummary || "暂无"
  };
  return source.replace(/\{\{(date|time|last_run_at|last_run_summary)\}\}/g, (_, key) => values[key]);
}
function localDateOffset(days = 0) {
  const d = /* @__PURE__ */ new Date();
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
  const rawItems = Array.isArray(timesOrText) ? timesOrText : String(timesOrText || "").split(/[,，\s]+/);
  const seen = /* @__PURE__ */ new Set();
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
    const matched = list.find((s) => s && s.id === preferredId && typeof s.cwd === "string" && s.cwd.trim());
    if (matched) return matched.cwd.trim();
  }
  const firstWithCwd = list.find((s) => s && typeof s.cwd === "string" && s.cwd.trim());
  return firstWithCwd ? firstWithCwd.cwd.trim() : "";
}
function formatWeekdaysText(weekdays) {
  const selected = new Set(Array.isArray(weekdays) ? weekdays : []);
  const ordered = WEEKDAY_ITEMS.filter((item) => selected.has(item.value));
  return ordered.map((item) => item.label);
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
      const days = String(draft.daysText || "").split(/[,，\s]+/).map((item) => Number.parseInt(item, 10)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 31);
      const parts = days.map((d) => `${d} 日`);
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
  const initialTimes = Array.isArray(prefill.schedule?.times) && prefill.schedule.times.length ? parseTimesList(prefill.schedule.times) : ["09:00", "18:00"];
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
    archiveOnRead: prefill.archiveOnRead !== void 0 ? Boolean(prefill.archiveOnRead) : (prefill.mode || (prefill.sessionId ? "bound_session" : "new_session")) === "new_session",
    timeoutMinutes: typeof prefill.timeoutMinutes === "number" && prefill.timeoutMinutes >= 1 ? Math.round(prefill.timeoutMinutes) : 30,
    maxTurns: typeof prefill.maxTurns === "number" && prefill.maxTurns >= 0 ? Math.round(prefill.maxTurns) : 0,
    confirmDirtyYolo: Boolean(prefill.allowDirtyYolo),
    lastRunAt: prefill.lastRunAt || "",
    lastSummary: prefill.lastSummary || "",
    enabled: prefill.enabled !== void 0 ? Boolean(prefill.enabled) : true,
    scheduleKind,
    date: prefill.schedule?.date || localDateOffset(0),
    time: normalizeClock(prefill.schedule?.time, "09:00"),
    minute: typeof prefill.schedule?.minute === "number" ? prefill.schedule.minute : 0,
    weekdays: hasExplicitWeekdays ? [...prefill.schedule.weekdays] : weekdaysAutoDefault ? [1] : [],
    weekdaysAutoDefault,
    daysText: Array.isArray(prefill.schedule?.daysOfMonth) && prefill.schedule.daysOfMonth.length ? prefill.schedule.daysOfMonth.join(",") : "1",
    lastDay: Boolean(prefill.schedule?.lastDay),
    intervalValue: prefill.schedule?.intervalValue || 30,
    intervalUnit: prefill.schedule?.intervalUnit || "minutes",
    testMode: Boolean(prefill.schedule?.testMode),
    timesText: (initialTimes.length ? initialTimes : ["09:00", "18:00"]).join(", "),
    startDate: prefill.schedule?.startDate || "",
    endDate: prefill.schedule?.endDate || ""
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
      const rawDays = String(draft.daysText || "").split(/[,，\s]+/).map((item) => Number.parseInt(item, 10)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 31);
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
        rule.times = String(draft.timesText || "").split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean);
      }
      if (Array.isArray(draft.weekdays) && draft.weekdays.length > 0) {
        rule.weekdays = [...draft.weekdays];
      }
      break;
    }
  }
  return rule;
}

// plugins/scheduler-src/src/model/next-run.js
var MINUTE_MS = 6e4;
function wallClock(year, month, day, hour = 0, minute = 0) {
  const value = /* @__PURE__ */ new Date(0);
  value.setUTCFullYear(year, month, day);
  value.setUTCHours(hour, minute, 0, 0);
  return value;
}
function localInstant(wall) {
  const localGuess = new Date(+wall + wall.getTimezoneOffset() * MINUTE_MS);
  return new Date(+wall + localGuess.getTimezoneOffset() * MINUTE_MS);
}
function parseDate(value) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!parts) return null;
  const [year, month, day] = parts.slice(1).map(Number);
  const date = wallClock(year, month - 1, day);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}
function withClock(day, clock) {
  const [hour, minute] = clock.split(":").map(Number);
  return localInstant(wallClock(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, minute));
}
function nextRun(rule, now) {
  const startDay = parseDate(rule.startDate);
  const lastDay = parseDate(rule.endDate);
  const startAt = startDay ? +localInstant(startDay) : -Infinity;
  const endAt = lastDay ? +withClock(lastDay, "23:59") + MINUTE_MS - 1 : Infinity;
  if (!Number.isFinite(+now) || endAt < startAt || +now >= endAt) return null;
  const bounded = (candidate) => +candidate > +now && +candidate >= startAt && +candidate <= endAt;
  const anchor = new Date(+now < startAt ? startAt - 1 : +now);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const day = anchor.getDate();
  if (rule.kind === "once") {
    const date = parseDate(rule.date);
    if (!date || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rule.time || "")) return null;
    const candidate = withClock(date, rule.time);
    return candidate && bounded(candidate) ? candidate : null;
  }
  if (rule.kind === "interval") {
    const limit = rule.intervalUnit === "hours" ? 720 : 43200;
    if (!Number.isInteger(rule.intervalValue) || rule.intervalValue < 1 || rule.intervalValue > limit || rule.intervalUnit === "minutes" && !rule.testMode && rule.intervalValue < 5) return null;
    const step = rule.intervalValue * (rule.intervalUnit === "hours" ? 60 : 1) * MINUTE_MS;
    const time = !startDay ? Math.floor(+now / MINUTE_MS) * MINUTE_MS + step : +now < startAt ? startAt : startAt + (Math.floor((+now - startAt) / step) + 1) * step;
    const candidate = new Date(time);
    return bounded(candidate) ? candidate : null;
  }
  if (rule.kind === "hourly") {
    if (!Number.isInteger(rule.minute) || rule.minute < 0 || rule.minute > 59) return null;
    for (let i = 0; i < 24 * 400; i += 1) {
      const candidate = localInstant(wallClock(year, month, day, anchor.getHours() + i, rule.minute));
      if (+candidate > endAt) return null;
      if (bounded(candidate)) return candidate;
    }
    return null;
  }
  if (rule.kind === "monthly") {
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(rule.time || "")) return null;
    const validDays = (rule.daysOfMonth || []).filter((dayOfMonth) => Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31);
    if (!validDays.length && !rule.lastDay) return null;
    for (let i = 0; i < 120; i += 1) {
      const last = wallClock(year, month + i + 1, 0).getUTCDate();
      const days2 = new Set(validDays.filter((dayOfMonth) => dayOfMonth <= last));
      if (rule.lastDay) days2.add(last);
      for (const dayOfMonth of [...days2].sort((a, b) => a - b)) {
        const candidate = withClock(wallClock(year, month + i, dayOfMonth), rule.time);
        if (+candidate > endAt) return null;
        if (bounded(candidate)) return candidate;
      }
    }
    return null;
  }
  const days = rule.kind === "weekdays" ? [1, 2, 3, 4, 5] : (rule.weekdays || []).filter((dayOfWeek) => Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek <= 6);
  if (rule.kind === "weekly" && !days.length) return null;
  const times = rule.kind === "times" ? [...rule.times || []].sort() : [rule.time];
  if (!times.length || times.some((time) => !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
  for (let i = 0; i < 400; i += 1) {
    const date = wallClock(year, month, day + i);
    if (+localInstant(date) > endAt) return null;
    if (days.length && !days.includes(date.getUTCDay())) continue;
    for (const clock of times) {
      const candidate = withClock(date, clock);
      if (bounded(candidate)) return candidate;
    }
  }
  return null;
}
function estimateNextRun(draft = {}, now = /* @__PURE__ */ new Date()) {
  if (draft.scheduleKind === "times" && !Array.isArray(draft.times)) return null;
  if (draft.scheduleKind === "monthly" && !Array.isArray(draft.daysOfMonth)) return null;
  const rule = buildScheduleRule(draft);
  if (draft.scheduleKind === "monthly") rule.daysOfMonth = draft.daysOfMonth;
  return nextRun(rule, now);
}

// plugins/scheduler-src/src/styles/dialog.css
var dialog_default = '.ekd-sched-dialog{\n  position:fixed; z-index:9999; -webkit-app-region:no-drag; width:min(660px,calc(100vw - 36px));\n  max-height:min(860px,calc(100vh - 48px)); padding:0; border:1px solid var(--ekdp-line); border-radius:12px;\n  background:var(--ekdp-bg); color:var(--ekdp-text); font:13.5px/1.5 var(--ekdp-font-ui);\n  box-shadow:0 24px 64px rgba(0,0,0,.32);\n}\n.ekd-sched-dialog::backdrop{background:rgba(0,0,0,.44);}\n.ekd-sched-dialog button,.ekd-sched-dialog input,.ekd-sched-dialog select,.ekd-sched-dialog textarea{\n  -webkit-app-region:no-drag; position:relative; z-index:1;\n}\n.ekd-sd-head{\n  display:flex; align-items:flex-start; gap:12px; padding:16px 20px 12px;\n  border-bottom:1px solid var(--ekdp-line);\n}\n.ekd-sd-head h2{margin:0; font-size:16px; font-weight:600;}\n.ekd-sd-head p{margin:3px 0 0; font-size:12px; color:var(--ekdp-text-muted);}\n.ekd-sd-close{\n  margin-left:auto; flex:none; width:28px; height:28px; border:0; border-radius:6px; background:transparent;\n  color:inherit; cursor:pointer; display:inline-flex; align-items:center; justify-content:center;\n}\n.ekd-sd-close:hover{background:var(--ekdp-hover);}\n.ekd-sd-body{display:flex; flex-direction:column; gap:14px; padding:16px 20px; overflow-y:auto; max-height:min(68vh,620px);}\n.ekd-sd-field{display:flex; flex-direction:column; gap:5px;}\n.ekd-sd-label{display:flex; align-items:baseline; justify-content:space-between; gap:8px; font-size:12.5px;}\n.ekd-sd-label strong{font-weight:600;}\n.ekd-sd-hint{font-size:12px; color:var(--ekdp-text-muted); margin:0; line-height:1.45;}\n.ekd-sd-input,.ekd-sd-select,.ekd-sd-textarea{\n  width:100%; min-width:0; padding:7px 12px; border:1px solid var(--color-line-strong,var(--ekdp-border)); border-radius:var(--ekdp-radius-md); background:transparent;\n  color:var(--ekdp-text); font:inherit;\n}\n.ekd-sd-textarea{min-height:84px; resize:vertical; line-height:1.5;}\n.ekd-sd-row{display:flex; flex-wrap:wrap; gap:8px; align-items:center;}\n.ekd-sd-grid2{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px;}\n.ekd-sd-path-row{display:flex; align-items:center; gap:8px;}\n.ekd-sd-path-row .ekd-sd-input{flex:1 1 auto; min-width:0;}\n.ekd-sd-pick-btn{\n  display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px;\n  border:1px solid var(--ekdp-line); border-radius:7px; background:var(--ekdp-bg-secondary);\n  color:var(--ekdp-text); font:inherit; font-size:12.5px; font-weight:500; cursor:pointer; white-space:nowrap;\n  flex:none;\n}\n.ekd-sd-pick-btn:hover:not([disabled]){background:var(--ekdp-hover);}\n.ekd-sd-pick-btn[disabled]{opacity:.55; cursor:not-allowed;}\n.ekd-sd-chips{display:flex; flex-wrap:wrap; gap:6px;}\n.ekd-sd-chip{\n  height:26px; padding:0 11px; border:1px solid var(--ekdp-line); border-radius:999px;\n  background:var(--ekdp-bg); color:inherit; font:inherit; font-size:12px; cursor:pointer;\n  font-variant-numeric:tabular-nums;\n}\n.ekd-sd-chip:hover{background:var(--ekdp-hover);}\n.ekd-sd-chip[aria-pressed="true"]{\n  border-color:var(--ekdp-accent); background:color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n  color:var(--ekdp-accent); font-weight:600;\n}\n.ekd-sd-seg{\n  display:inline-flex; gap:2px; padding:2px; border:1px solid var(--ekdp-line); border-radius:var(--ekdp-radius-md); background:var(--ekdp-bg);\n  width:fit-content;\n}\n.ekd-sd-seg button{\n  min-height:23px; padding:5px 12px; border:0; border-radius:var(--ekdp-radius-sm); background:transparent; color:var(--ekdp-text-muted);\n  font:500 var(--ekdp-text-sm)/1 var(--ekdp-font-ui); cursor:pointer;\n}\n.ekd-sd-seg button[aria-pressed="true"]{background:var(--color-surface-raised,var(--ekdp-active)); color:var(--ekdp-text);}\n.ekd-sd-sched-card{\n  display:flex; flex-direction:column; gap:12px; padding:14px 16px;\n  border-radius:var(--radius-xl,16px); background:var(--color-surface,var(--ekdp-bg-secondary));\n}\n.ekd-sd-preview{\n  display:flex; align-items:flex-start; gap:8px; padding:9px 11px; border-radius:8px;\n  border:1px solid color-mix(in srgb, var(--ekdp-accent) 30%, var(--ekdp-line));\n  background:color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color:var(--ekdp-text); font-size:12.5px;\n  font-weight:500; line-height:1.45; font-variant-numeric:tabular-nums;\n}\n.ekd-sd-preview svg{flex:none; margin-top:2px; color:var(--ekdp-accent);}\n.ekd-sd-freq-seg{\n  display:flex; flex-wrap:wrap; gap:2px; padding:2px; border-radius:var(--ekdp-radius-md); background:var(--ekdp-bg);\n  border:1px solid var(--ekdp-line);\n}\n.ekd-sd-freq-btn{\n  flex:1 1 auto; min-width:72px; min-height:23px; padding:5px 12px; border:0; border-radius:var(--ekdp-radius-sm);\n  background:transparent; color:var(--ekdp-text-muted); font:500 var(--ekdp-text-sm)/1 var(--ekdp-font-ui); cursor:pointer;\n  white-space:nowrap;\n}\n.ekd-sd-freq-btn:hover{color:var(--ekdp-text);}\n.ekd-sd-freq-btn[aria-pressed="true"]{\n  background:var(--color-surface-raised,var(--ekdp-active)); color:var(--ekdp-text);\n}\n.ekd-sd-subblock{display:flex; flex-direction:column; gap:7px;}\n.ekd-sd-sublabel{font-size:12px; font-weight:600; color:var(--ekdp-text);}\n.ekd-sd-time-row{display:flex; align-items:center; flex-wrap:wrap; gap:8px;}\n.ekd-sd-time-picker{\n  display:inline-flex; align-items:center; gap:2px; padding:2px 6px; border:1px solid var(--ekdp-line);\n  border-radius:8px; background:var(--ekdp-bg);\n}\n.ekd-sd-time-seg{\n  width:58px; height:28px; padding:0 4px; border:0; border-radius:5px; background:transparent;\n  color:var(--ekdp-text); font:inherit; font-size:13px; font-weight:500; font-variant-numeric:tabular-nums;\n  text-align:center; cursor:pointer;\n}\n.ekd-sd-time-colon{font-weight:600; color:var(--ekdp-text-muted); font-variant-numeric:tabular-nums; user-select:none;}\n.ekd-sd-day-row{display:flex; align-items:center; flex-wrap:wrap; gap:8px;}\n.ekd-sd-days{display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;}\n.ekd-sd-day-btn{\n  width:31px; height:31px; padding:0; border:1px solid var(--ekdp-line); border-radius:999px;\n  background:var(--ekdp-bg); color:var(--ekdp-text); font:inherit; font-size:12px; font-weight:500;\n  cursor:pointer; display:inline-flex; align-items:center; justify-content:center;\n}\n.ekd-sd-day-btn:hover{background:var(--ekdp-hover);}\n.ekd-sd-day-btn[aria-pressed="true"]{\n  border-color:var(--ekdp-accent); background:var(--ekdp-accent); color:var(--color-text-on-accent,#fff);\n  font-weight:600;\n}\n.ekd-sd-times-list{display:flex; flex-wrap:wrap; gap:6px;}\n.ekd-sd-time-tag{\n  display:inline-flex; align-items:center; gap:5px; height:27px; padding:0 6px 0 10px;\n  border:1px solid color-mix(in srgb, var(--ekdp-accent) 32%, var(--ekdp-line)); border-radius:999px;\n  background:var(--ekdp-bg); font-size:12.5px; font-weight:500; font-variant-numeric:tabular-nums;\n}\n.ekd-sd-time-remove{\n  width:18px; height:18px; padding:0; border:0; border-radius:999px; background:transparent;\n  color:var(--ekdp-text-muted); cursor:pointer; display:inline-flex; align-items:center; justify-content:center;\n  font-size:13px; line-height:1;\n}\n.ekd-sd-time-remove:hover{background:var(--ekdp-hover); color:var(--ekdp-danger);}\n.ekd-sd-validity{display:flex; flex-direction:column; gap:8px; padding-top:10px; border-top:1px solid var(--ekdp-line);}\n.ekd-sd-date-wrap{display:flex; align-items:center; gap:6px;}\n.ekd-sd-date-wrap .ekd-sd-input{flex:1 1 auto; min-width:0;}\n.ekd-sd-mini-btn{\n  height:26px; padding:0 9px; border:1px solid var(--ekdp-line); border-radius:6px; background:var(--ekdp-bg);\n  color:var(--ekdp-text-muted); font:inherit; font-size:11.5px; cursor:pointer; white-space:nowrap; flex:none;\n}\n.ekd-sd-mini-btn:hover{background:var(--ekdp-hover); color:var(--ekdp-text);}\n.ekd-sd-error{\n  padding:8px 10px; border-radius:7px; background:color-mix(in srgb, var(--ekdp-danger) 12%, transparent);\n  color:var(--ekdp-danger); font-size:12.5px;\n}\n.ekd-sd-var-bar{display:flex; align-items:center; flex-wrap:wrap; gap:6px;}\n.ekd-sd-var-preview{\n  padding:8px 10px; border:1px solid var(--ekdp-line); border-radius:7px; background:var(--ekdp-bg-secondary);\n  font-size:12px; line-height:1.5; color:var(--ekdp-text); white-space:pre-wrap; word-break:break-word;\n  max-height:110px; overflow-y:auto;\n}\n.ekd-sd-var-preview.empty{color:var(--ekdp-text-muted);}\n.ekd-sd-warn{\n  display:flex; flex-direction:column; gap:6px; padding:9px 11px;\n  border:1px solid color-mix(in srgb, var(--ekdp-warning) 45%, transparent); border-radius:8px;\n  background:color-mix(in srgb, var(--ekdp-warning) 12%, transparent); color:var(--ekdp-text); font-size:12px;\n  line-height:1.5;\n}\n.ekd-sd-warn-sample{\n  margin:0; padding:6px 8px; border-radius:6px; background:color-mix(in srgb, var(--ekdp-bg) 70%, transparent);\n  font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11px; white-space:pre-wrap;\n  color:var(--ekdp-text-muted);\n}\n.ekd-sd-ok-hint{font-size:12px; color:var(--ekdp-success); margin:0;}\n.ekd-sd-check{\n  display:inline-flex; align-items:flex-start; gap:7px; font-size:12.5px; line-height:1.45;\n  color:var(--ekdp-text); cursor:pointer;\n}\n.ekd-sd-check input{margin-top:2px; flex:none;}\n.ekd-sched-dialog label:has(> .ekdp-p-switch){display:flex; align-items:center; justify-content:space-between; gap:12px; font-size:var(--ekdp-text-sm); cursor:pointer;}\n.ekd-sched-dialog label > .ekdp-p-switch{order:1;}\n.ekd-sd-foot{\n  display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:12px 20px 16px;\n  border-top:1px solid var(--ekdp-line);\n}\n.ekd-sd-foot-note{margin-right:auto; font-size:11.5px; color:var(--ekdp-text-muted);}\n.ekd-sd-btn{\n  height:32px; padding:0 10px; border:1px solid transparent; border-radius:var(--radius-button,10px); background:var(--ekdp-hover);\n  color:inherit; font:inherit; font-size:12.5px; cursor:pointer; white-space:nowrap;\n}\n.ekd-sd-btn:not(.primary):hover:not([disabled]){background:var(--ekdp-active);}\n.ekd-sd-btn[disabled]{opacity:.5; cursor:not-allowed;}\n.ekd-sd-btn.primary{\n  border-color:transparent; background:var(--ekdp-accent); color:var(--color-text-on-accent,#fff);\n  font-weight:600;\n}\n';

// plugins/scheduler-src/src/services/workspace.js
var GIT_CHECK_TIMEOUT_MS = 6500;
async function checkWorkspace(request, cwd, signal, timeoutMs = GIT_CHECK_TIMEOUT_MS) {
  if (!/^(?:\/|[a-z]:[\\/]|\\\\)/i.test(cwd)) return { kind: "unknown", error: "请填写可访问的项目绝对路径" };
  if (signal?.aborted) return { kind: "unknown", error: "检查已取消" };
  const controller = new AbortController();
  let timer;
  let onAbort;
  try {
    const status = await Promise.race([
      Promise.resolve().then(() => request("schedule.checkGit", { cwd }, { signal: controller.signal })),
      new Promise((resolve) => {
        onAbort = () => {
          resolve({ error: "检查已取消" });
          controller.abort();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        timer = setTimeout(() => {
          resolve({ error: "Git 工作区检查超时" });
          controller.abort();
        }, timeoutMs);
      })
    ]);
    if (status?.error || typeof status?.isGitRepo !== "boolean" || typeof status?.clean !== "boolean") {
      return { kind: "unknown", error: status?.error || "核心未返回可核对的 Git 状态" };
    }
    if (!status.clean) return status.isGitRepo ? { ...status, kind: "dirty" } : { kind: "unknown", error: "核心返回的 Git 状态不一致" };
    return { ...status, kind: status.isGitRepo ? "clean" : "outside-git" };
  } catch (error) {
    return { kind: "unknown", error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
function createWorkspaceCheck(request, onChange) {
  let current = null;
  function invalidate() {
    if (!current) return;
    clearTimeout(current.timer);
    current.controller.abort();
    current = null;
  }
  function start(entry) {
    clearTimeout(entry.timer);
    entry.promise = checkWorkspace(request, entry.cwd, entry.controller.signal).then((status) => {
      if (entry !== current) return null;
      entry.status = status;
      onChange();
      return { cwd: entry.cwd, status };
    });
    return entry.promise;
  }
  function schedule(cwd, delay = 0) {
    invalidate();
    if (cwd === null) return;
    const entry = { cwd, status: null, controller: new AbortController(), timer: null, promise: null };
    current = entry;
    if (delay) entry.timer = setTimeout(() => void start(entry), delay);
    else void start(entry);
    onChange();
  }
  return {
    schedule,
    async ensure(cwd, { revalidate = false } = {}) {
      if (current?.cwd !== cwd || revalidate && current.status) schedule(cwd);
      const entry = current;
      return entry.promise || start(entry);
    },
    status: () => current?.status || null,
    pending: () => current !== null && current.status === null,
    dispose: invalidate
  };
}
var requiresWorkspaceConfirmation = (status) => status?.kind === "dirty" || status?.kind === "unknown";
function workspaceRiskKey(status) {
  return JSON.stringify([status?.kind, status?.error, status?.dirtyCount, status?.sample]);
}

// plugins/build/shared/dom.js
function observeTheme(ctx, root, applyScheme = () => {
}) {
  const applyTheme = (theme) => {
    const scheme = theme?.scheme === "dark" ? "dark" : "light";
    root.dataset.ekdpScheme = scheme;
    root.dataset.colorScheme = scheme;
    applyScheme(scheme);
  };
  applyTheme(ctx.ui?.theme?.());
  const themeSub = ctx.ui?.onThemeChange?.(applyTheme);
  return () => themeSub?.dispose?.();
}

// plugins/scheduler-src/src/styles/scheduler.css
var scheduler_default = ':host{\n  display:flex; flex-direction:column; flex:1 1 auto; min-width:0; min-height:0; height:100%;\n  color:var(--ekdp-text); font:13.5px/1.5 var(--ekdp-font-ui);\n}\n*{box-sizing:border-box;}\n.sched-shell{\n  display:flex; flex-direction:column; flex:1 1 auto; min-height:0; background:var(--ekdp-bg);\n  -webkit-app-region:no-drag; position:relative; z-index:1;\n}\nbutton,input,select,textarea,.sched-tab{-webkit-app-region:no-drag; position:relative; z-index:1;}\n.sched-head{\n  display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px 16px;\n  padding:14px 20px 12px; border-bottom:1px solid var(--ekdp-line); background:var(--ekdp-bg);\n  -webkit-app-region:no-drag; position:relative; z-index:1;\n}\n.sched-head-main{display:flex; flex-direction:column; gap:2px; min-width:0; flex:1 1 220px;}\n.sched-head-title-row{display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0;}\n.sched-title{margin:0; font-size:16px; font-weight:600; letter-spacing:-0.01em;}\n.sched-subtitle{margin:0; font-size:12px; color:var(--ekdp-text-muted); line-height:1.45;}\n.sched-head-actions{\n  margin-left:auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap; flex-shrink:0;\n  -webkit-app-region:no-drag; position:relative; z-index:1;\n}\n.sched-shell.compact .sched-head{padding:12px 14px 10px; gap:8px 10px;}\n.sched-shell.compact .sched-title{font-size:14.5px;}\n.sched-shell.compact .sched-tabs{padding:8px 14px 0;}\n.sched-shell.compact .sched-banner{margin:10px 14px 0;}\n.sched-shell.compact .sched-body{padding:12px 14px 18px;}\n.sched-tabs{display:flex; align-items:center; gap:6px; padding:8px 20px 0; border-bottom:1px solid var(--ekdp-line);}\n.sched-tab{\n  position:relative; z-index:1; -webkit-app-region:no-drag; display:inline-flex; align-items:center; gap:6px;\n  padding:7px 12px 9px; border:0; border-bottom:2px solid transparent; background:transparent;\n  color:var(--ekdp-text-muted); font:inherit; font-size:13px; cursor:pointer;\n}\n.sched-tab:hover{color:var(--ekdp-text);}\n.sched-tab[aria-selected="true"]{color:var(--ekdp-text); font-weight:600; border-bottom-color:var(--ekdp-accent);}\n.sched-badge{\n  display:inline-flex; align-items:center; justify-content:center; min-width:18px; height:18px; padding:0 5px;\n  border-radius:999px; background:var(--ekdp-bg-secondary); color:var(--ekdp-text-muted); font-size:11px;\n  font-variant-numeric:tabular-nums;\n}\n.sched-badge.unread{background:var(--ekdp-accent); color:var(--color-text-on-accent, #fff);}\n.sched-banner{\n  margin:10px 20px 0; padding:9px 12px; border-radius:8px; border:1px solid var(--ekdp-line);\n  background:var(--ekdp-bg-secondary); font-size:12.5px; line-height:1.5; color:var(--ekdp-text-muted);\n}\n.sched-banner.warn{\n  border-color:color-mix(in srgb, var(--ekdp-warning) 42%, transparent);\n  background:color-mix(in srgb, var(--ekdp-warning) 12%, transparent); color:var(--ekdp-text);\n}\n.sched-banner.error{\n  border-color:color-mix(in srgb, var(--ekdp-danger) 42%, transparent);\n  background:color-mix(in srgb, var(--ekdp-danger) 12%, transparent); color:var(--ekdp-danger);\n}\n.sched-body{\n  flex:1 1 auto; min-height:0; overflow-y:auto; padding:14px 20px 20px; display:flex; flex-direction:column;\n  gap:10px;\n}\n.sched-toolbar{display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-bottom:6px;}\n.sched-card{\n  display:flex; flex-direction:column; gap:8px; padding:12px 14px; border:1px solid var(--ekdp-line);\n  border-radius:10px; background:var(--ekdp-bg-secondary);\n}\n.sched-card.unread{border-color:var(--ekdp-accent);}\n.sched-card-top{display:flex; align-items:center; gap:8px; min-width:0; flex-wrap:wrap;}\n.sched-card-title{\n  font-weight:600; font-size:13.5px; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;\n}\n.sched-pill{\n  display:inline-flex; align-items:center; gap:4px; height:20px; padding:0 7px; border-radius:999px;\n  font-size:11px; background:var(--ekdp-bg-secondary); color:var(--ekdp-text-muted); flex:none;\n}\n.sched-pill.ok{background:color-mix(in srgb, var(--ekdp-success) 15%, transparent); color:var(--ekdp-success);}\n.sched-pill.warn{background:color-mix(in srgb, var(--ekdp-warning) 16%, transparent); color:var(--ekdp-warning);}\n.sched-pill.danger{background:color-mix(in srgb, var(--ekdp-danger) 16%, transparent); color:var(--ekdp-danger);}\n.sched-pill.accent{background:color-mix(in srgb, var(--ekdp-accent) 14%, transparent); color:var(--ekdp-accent);}\n.sched-meta{display:flex; flex-direction:column; gap:3px; font-size:12px; color:var(--ekdp-text-muted);}\n.sched-meta strong{color:var(--ekdp-text); font-weight:500;}\n.sched-actions{display:flex; align-items:center; gap:6px; flex-wrap:wrap; padding-top:2px;}\n.sched-btn{\n  display:inline-flex; align-items:center; justify-content:center; gap:5px; height:32px; padding:0 10px;\n  border:1px solid transparent; border-radius:var(--radius-button,10px); background:var(--ekdp-hover); color:var(--ekdp-text);\n  font:inherit; font-size:12.5px; font-weight:500; white-space:nowrap; flex-shrink:0; cursor:pointer;\n}\n.sched-shell.compact .sched-btn{height:27px; padding:0 9px; font-size:12px;}\n.sched-btn:not(.primary):hover:not([disabled]){background:var(--ekdp-active);}\n.sched-btn[disabled]{opacity:.48; cursor:not-allowed;}\n.sched-btn.primary{\n  border-color:transparent; background:var(--ekdp-accent); color:var(--color-text-on-accent, #fff);\n  font-weight:600;\n}\n.sched-btn.primary:hover:not([disabled]){filter:brightness(1.06);}\n.sched-btn.danger{color:var(--ekdp-danger);}\n.sched-btn.quiet{border-color:transparent; background:var(--ekdp-bg-secondary); color:var(--ekdp-text-muted);}\n.sched-btn.quiet:hover:not([disabled]){background:var(--ekdp-hover); color:var(--ekdp-text);}\n.sched-select,.sched-input{\n  height:32px; padding:0 10px; border:1px solid var(--color-line-strong,var(--ekdp-border)); border-radius:var(--ekdp-radius-md); background:transparent;\n  color:var(--ekdp-text); font:inherit; font-size:12.5px;\n}\n.sched-empty{\n  padding:24px 16px; border:1px dashed var(--ekdp-line); border-radius:10px; text-align:center; display:flex;\n  flex-direction:column; align-items:center; gap:10px; color:var(--ekdp-text-muted);\n}\n.sched-empty p{margin:0; font-size:12.5px; max-width:360px; line-height:1.55;}\n.sched-tpl-row{display:flex; flex-wrap:wrap; gap:6px; justify-content:center;}\n.sched-unread-dot{width:7px; height:7px; border-radius:50%; background:var(--ekdp-accent); flex:none;}\ninput.ekdp-p-switch[type="checkbox"] {\n  appearance:none; position:relative; flex:none; box-sizing:border-box; width:32px; height:18px;\n  min-width:32px; min-height:18px; margin:0; padding:0; border:0; border-radius:var(--radius-full,999px);\n  background:color-mix(in srgb,var(--ekdp-text) 17%,transparent); cursor:pointer; vertical-align:middle;\n}\ninput.ekdp-p-switch::after {\n  content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%;\n  background:#fff; box-shadow:var(--ekdp-shadow-sm);\n}\ninput.ekdp-p-switch:checked { background:var(--ekdp-accent) }\ninput.ekdp-p-switch:checked::after { transform:translateX(14px) }\ninput.ekdp-p-switch:focus-visible { outline:2px solid var(--ekdp-accent); outline-offset:2px }\ninput.ekdp-p-switch:disabled { opacity:.5; cursor:not-allowed }\n@media (prefers-reduced-motion:no-preference) {\n  input.ekdp-p-switch::after { transition:transform .14s ease }\n}\n@media (forced-colors:active) {\n  input.ekdp-p-switch[type="checkbox"] { appearance:auto }\n  input.ekdp-p-switch::after { content:none }\n}\n.sched-check > .ekdp-p-switch{order:1;}\n.sched-check{display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--ekdp-text-muted); cursor:pointer;}\n.sched-switch{\n  margin-left:auto; display:inline-flex; align-items:center; gap:5px; padding:3px 9px; border-radius:999px;\n  border:1px solid var(--ekdp-line); background:transparent; color:inherit; font:inherit; font-size:11.5px;\n  cursor:pointer;\n}\n.sched-switch[aria-pressed="true"]{\n  border-color:var(--ekdp-accent); background:color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n}\n.sched-banner-row{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;}\n.sched-info-strip{\n  margin:10px 20px 0; padding:8px 12px; border-radius:8px; border:1px solid var(--ekdp-line);\n  background:var(--ekdp-bg-secondary); display:flex; align-items:center; justify-content:space-between;\n  gap:10px; flex-wrap:wrap; font-size:12px; line-height:1.5; color:var(--ekdp-text-muted);\n}\n.sched-shell.compact .sched-info-strip{margin:10px 14px 0;}\n.sched-link-btn{\n  border:0; padding:0; background:transparent; color:var(--ekdp-accent); font:inherit; font-size:12px;\n  font-weight:500; cursor:pointer; white-space:nowrap;\n}\n.sched-link-btn:hover{text-decoration:underline;}\n.sched-guardrails-bar{\n  display:flex; align-items:center; justify-content:space-between; gap:10px 14px; flex-wrap:wrap;\n  padding:9px 12px; border:1px solid var(--ekdp-line); border-radius:10px; background:var(--ekdp-bg-secondary);\n  font-size:12px; color:var(--ekdp-text-muted);\n}\n.sched-guardrails-group{display:flex; align-items:center; gap:8px 14px; flex-wrap:wrap;}\n.sched-guardrail-item{display:inline-flex; align-items:center; gap:6px;}\n.sched-guardrail-item input{width:64px; height:27px; padding:0 7px; font-variant-numeric:tabular-nums;}\n.sched-card.highlighted{\n  border-color:var(--ekdp-accent); box-shadow:0 0 0 2px color-mix(in srgb, var(--ekdp-accent) 14%, transparent);\n}\n.sched-meta-warn{color:var(--ekdp-warning); font-weight:500;}\n\n.sched-guardrails-title{color:var(--ekdp-text);font-weight:600;}\n.sched-prefs-notice{color:var(--ekdp-success);}\n';

// plugins/scheduler-src/src/ui/dom.js
var FOLDER_ICON = "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z";
var REFRESH_ICON = "M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 14.85-3.36L20 7M20 15a9 9 0 0 1-14.85 3.36L4 17";
var BACK_ICON = "M19 12H5m6-6-6 6 6 6";
function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}
function el(doc, tag, props, children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === void 0 || value === null || tag === "select" && key === "value") continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = String(value);
    else if (key === "value") node.value = String(value);
    else if (key === "checked") node.checked = Boolean(value);
    else if (key === "disabled") node.disabled = Boolean(value);
    else if (key === "hidden") node.hidden = Boolean(value);
    else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, String(value));
  }
  for (const child of children || []) {
    if (child === null || child === void 0 || child === false) continue;
    node.append(typeof child === "string" ? doc.createTextNode(child) : child);
  }
  if (tag === "select" && props?.value != null) node.value = String(props.value);
  return node;
}
function makeSvg(doc, pathD, size = 14) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  svg.append(path);
  return svg;
}
function mountShell(ctx, element, compact = false) {
  const doc = element.ownerDocument;
  const host = doc.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = scheduler_default;
  const shell = doc.createElement("div");
  shell.className = compact ? "sched-shell compact" : "sched-shell";
  const stopTheme = observeTheme(ctx, host);
  shadow.append(style, shell);
  element.append(host);
  return { shell, dispose() {
    stopTheme();
    host.remove();
  } };
}
function syncChildren(parent, nodes) {
  const existing = Array.from(parent.childNodes || parent.children);
  if (existing.length === nodes.length && existing.every((node, index) => node === nodes[index])) return;
  if (typeof parent.insertBefore !== "function") {
    parent.replaceChildren(...nodes);
    return;
  }
  const wanted = new Set(nodes);
  for (const node of existing) if (!wanted.has(node)) node.remove();
  let cursor = parent.firstChild || parent.children[0] || null;
  for (const node of nodes) {
    if (node === cursor) cursor = cursor.nextSibling || cursor.nextElementSibling || null;
    else parent.insertBefore(node, cursor);
  }
}

// plugins/scheduler-src/src/ui/task-dialog.js
function createTaskDialog({ ctx, state, isDisposed, refreshSessions, refreshModels, refreshAll }) {
  let dialogEl = null;
  let dialogStyleEl = null;
  let dialogCleanup;
  function closeDialog() {
    const dialog = dialogEl;
    if (!dialog) return;
    dialogEl = null;
    dialog.removeEventListener?.("close", closeDialog);
    dialogCleanup?.();
    dialogCleanup = void 0;
    if (dialog.open) dialog.close?.();
    dialog.remove();
  }
  function ensureDialogStyle() {
    if (dialogStyleEl && dialogStyleEl.isConnected) return;
    dialogStyleEl = document.createElement("style");
    dialogStyleEl.dataset.ekdSchedDialog = "1";
    dialogStyleEl.textContent = dialog_default;
    document.head.append(dialogStyleEl);
  }
  function openTaskDialog(prefill = {}, options = {}) {
    if (isDisposed()) return;
    closeDialog();
    ensureDialogStyle();
    const doc = document;
    const draft = defaultDraft(prefill);
    const activeSessionId = ctx.sessions?.activeId?.() || ctx.activeSessionId?.() || state.rightPanelSessionId || "";
    if (!draft.cwd) {
      draft.cwd = resolveDefaultCwd(prefill.cwd, state.sessions, draft.sessionId, activeSessionId);
    }
    let busy = false;
    let pickingDir = false;
    let dirPickerUnavailable = false;
    let dirPickerHint = "";
    let pendingTime = "12:00";
    let errorMsg = "";
    let refreshYoloRegion;
    let refreshDialogCatalog;
    let confirmedWorkspace = null;
    let cwdEditRevision = 0;
    let catalogPending = true;
    let pendingFocusYoloRisk = Boolean(options?.focusYoloRisk);
    const request = (...args) => ctx.core.request(...args);
    const workspace = createWorkspaceCheck(request, () => {
      if (isMounted()) refreshYoloRegion?.();
    });
    const isMounted = () => !isDisposed() && dialogEl === dialog && dialog.isConnected;
    function effectiveYoloCwd() {
      if (draft.mode === "bound_session") {
        return String(state.sessions.find((s) => s.id === draft.sessionId)?.cwd || draft.cwd || "").trim();
      }
      return String(draft.cwd || "").trim();
    }
    function clearWorkspaceConfirmation() {
      confirmedWorkspace = null;
      draft.confirmDirtyYolo = false;
    }
    function currentConfirmationScope() {
      return {
        permissionMode: draft.permissionMode,
        mode: draft.mode,
        sessionId: draft.mode === "bound_session" ? draft.sessionId : "",
        cwd: effectiveYoloCwd()
      };
    }
    function isWorkspaceConfirmed(scope, status) {
      if (!confirmedWorkspace || !requiresWorkspaceProtection(scope.permissionMode) || !status) return false;
      return confirmedWorkspace.permissionMode === scope.permissionMode && confirmedWorkspace.mode === scope.mode && confirmedWorkspace.sessionId === scope.sessionId && confirmedWorkspace.cwd === scope.cwd && confirmedWorkspace.risk === workspaceRiskKey(status);
    }
    function scheduleGitCheck(immediate = false) {
      const scope = currentConfirmationScope();
      if (confirmedWorkspace && (confirmedWorkspace.permissionMode !== scope.permissionMode || confirmedWorkspace.mode !== scope.mode || confirmedWorkspace.sessionId !== scope.sessionId || confirmedWorkspace.cwd !== scope.cwd)) {
        clearWorkspaceConfirmation();
      }
      workspace.schedule(requiresWorkspaceProtection(scope.permissionMode) ? scope.cwd : null, immediate ? 0 : 320);
    }
    const dialog = doc.createElement("dialog");
    let dialogBody = null;
    dialog.className = "ekd-sched-dialog";
    dialog.setAttribute("aria-label", draft.id ? "编辑定时任务" : "新建定时任务");
    function createTimePicker(value, onChange) {
      const normalized = normalizeClock(value, "09:00");
      const [initH, initM] = normalized.split(":");
      const hourOptions = [];
      for (let h = 0; h < 24; h += 1) {
        const str = String(h).padStart(2, "0");
        hourOptions.push(el(doc, "option", { value: str, text: str }));
      }
      const minuteOptions = [];
      for (let m = 0; m < 60; m += 1) {
        const str = String(m).padStart(2, "0");
        minuteOptions.push(el(doc, "option", { value: str, text: str }));
      }
      const hourSel = el(doc, "select", {
        class: "ekd-sd-time-seg",
        "aria-label": "小时"
      }, hourOptions);
      hourSel.value = initH;
      const minSel = el(doc, "select", {
        class: "ekd-sd-time-seg",
        "aria-label": "分钟"
      }, minuteOptions);
      minSel.value = initM;
      const emit = () => onChange(`${hourSel.value}:${minSel.value}`);
      hourSel.addEventListener("change", emit);
      minSel.addEventListener("change", emit);
      return el(doc, "div", { class: "ekd-sd-time-picker" }, [
        hourSel,
        el(doc, "span", { class: "ekd-sd-time-colon", text: ":" }),
        minSel
      ]);
    }
    function createWeekdayPicker(options2 = {}) {
      const allowEmpty = Boolean(options2.allowEmpty);
      const selected = new Set(Array.isArray(draft.weekdays) ? draft.weekdays : []);
      const dayButtons = el(doc, "div", { class: "ekd-sd-days", role: "group", "aria-label": "选择星期" }, WEEKDAY_ITEMS.map((wd) => {
        const active = selected.has(wd.value);
        return el(doc, "button", {
          type: "button",
          class: "ekd-sd-day-btn",
          text: wd.short,
          title: wd.label,
          "aria-label": wd.label,
          "aria-pressed": active ? "true" : "false",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            if (active) draft.weekdays = draft.weekdays.filter((v) => v !== wd.value);
            else draft.weekdays = [...draft.weekdays, wd.value];
            renderDialog();
          }
        });
      }));
      const quickBtns = [
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: "工作日",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = [1, 2, 3, 4, 5];
            renderDialog();
          }
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: "周末",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = [0, 6];
            renderDialog();
          }
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-mini-btn",
          text: allowEmpty ? "不限（每天）" : "全选",
          onClick: () => {
            draft.weekdaysAutoDefault = false;
            draft.weekdays = allowEmpty ? [] : [1, 2, 3, 4, 5, 6, 0];
            renderDialog();
          }
        })
      ];
      return el(doc, "div", { class: "ekd-sd-day-row" }, [
        dayButtons,
        el(doc, "div", { class: "ekd-sd-chips" }, quickBtns)
      ]);
    }
    const focusKey = (node) => (node && node.getAttribute ? node.getAttribute("data-ekd-focus") : "") || "";
    function captureFocus(bodyEl) {
      const active = doc.activeElement;
      const key = focusKey(active);
      const scrollTop = bodyEl ? bodyEl.scrollTop : 0;
      if (!key) return { key: "", scrollTop, start: null, end: null };
      let start = null;
      let end = null;
      try {
        if (typeof active.selectionStart === "number") {
          start = active.selectionStart;
          end = active.selectionEnd;
        }
      } catch (error) {
        start = null;
      }
      return { key, scrollTop, start, end };
    }
    function restoreFocus(bodyEl, saved) {
      if (!bodyEl) return;
      if (saved.scrollTop) bodyEl.scrollTop = saved.scrollTop;
      if (!saved.key) return;
      const target = bodyEl.querySelector(`[data-ekd-focus="${saved.key}"]`);
      if (!target || typeof target.focus !== "function") return;
      target.focus({ preventScroll: true });
      if (saved.start != null && typeof target.setSelectionRange === "function") {
        try {
          target.setSelectionRange(saved.start, saved.end ?? saved.start);
        } catch (error) {
        }
      }
    }
    function renderDialog() {
      const selectedModel = state.models.find((m) => m.id === draft.model) || null;
      const modelsReady = !catalogPending && !state.loadingModels && state.models.length > 0;
      const efforts = effortOptionsForModel(selectedModel);
      if (modelsReady && selectedModel && draft.effort && !efforts.some((e) => e.value === draft.effort)) {
        draft.effort = "";
      }
      const bodyChildren = [];
      if (!draft.id) {
        const tplChips = el(doc, "div", { class: "ekd-sd-chips" }, READONLY_TEMPLATES.map(
          (tpl) => el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: tpl.label,
            onClick: () => {
              draft.name = tpl.name;
              draft.prompt = tpl.prompt;
              if (draft.permissionMode !== "manual") clearWorkspaceConfirmation();
              draft.permissionMode = "manual";
              renderDialog();
              scheduleGitCheck(true);
            }
          })
        ));
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "只读分析模板" })]),
          tplChips
        ]));
      }
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "任务名称" })]),
        el(doc, "input", {
          type: "text",
          class: "ekd-sd-input",
          placeholder: "例如：每日代码变更摘要",
          "data-ekd-focus": "name",
          value: draft.name,
          onInput: (e) => {
            draft.name = e.target.value;
          }
        })
      ]));
      const promptPreviewEl = el(doc, "div", {
        class: `ekd-sd-var-preview${draft.prompt.trim() ? "" : " empty"}`,
        "data-ekd-prompt-preview": "true",
        text: draft.prompt.trim() ? previewPromptTemplate(draft.prompt, { lastRunAt: draft.lastRunAt, lastRunSummary: draft.lastSummary }) : "支持插入下方变量；输入提示词后在此实时预览实际发送内容。"
      });
      const updatePromptPreview = () => {
        if (draft.prompt.trim()) {
          promptPreviewEl.className = "ekd-sd-var-preview";
          promptPreviewEl.textContent = previewPromptTemplate(draft.prompt, {
            lastRunAt: draft.lastRunAt,
            lastRunSummary: draft.lastSummary
          });
        } else {
          promptPreviewEl.className = "ekd-sd-var-preview empty";
          promptPreviewEl.textContent = "支持插入下方变量；输入提示词后在此实时预览实际发送内容。";
        }
      };
      const promptTextarea = el(doc, "textarea", {
        class: "ekd-sd-textarea",
        placeholder: "任务到点后将自动发送此提示词…",
        "data-ekd-focus": "prompt",
        value: draft.prompt,
        onInput: (e) => {
          draft.prompt = e.target.value;
          updatePromptPreview();
        }
      });
      const varBar = el(doc, "div", { class: "ekd-sd-var-bar", role: "group", "aria-label": "插入提示词变量" }, [
        el(doc, "span", { class: "ekd-sd-hint", text: "插入变量：" }),
        ...PROMPT_VARIABLES.map((variable) => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: `${variable.token} ${variable.label}`,
          title: `${variable.label}（${variable.hint}）`,
          "data-ekd-var-token": variable.token,
          onClick: () => {
            const current = String(draft.prompt || "");
            const hasSelection = typeof promptTextarea.selectionStart === "number" && typeof promptTextarea.selectionEnd === "number";
            if (hasSelection) {
              const start = promptTextarea.selectionStart;
              const end = promptTextarea.selectionEnd;
              const next = current.slice(0, start) + variable.token + current.slice(end);
              draft.prompt = next;
              promptTextarea.value = next;
              const caret = start + variable.token.length;
              if (typeof promptTextarea.setSelectionRange === "function") {
                promptTextarea.setSelectionRange(caret, caret);
              }
              if (typeof promptTextarea.focus === "function") {
                promptTextarea.focus();
              }
            } else {
              const next = current ? `${current}${current.endsWith(" ") || current.endsWith("\n") ? "" : " "}${variable.token}` : variable.token;
              draft.prompt = next;
              promptTextarea.value = next;
            }
            updatePromptPreview();
          }
        }))
      ]);
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [
          el(doc, "strong", { text: "提示词" }),
          el(doc, "span", { class: "ekd-sd-hint", text: "运行前自动展开变量" })
        ]),
        promptTextarea,
        varBar,
        el(doc, "span", { class: "ekd-sd-hint", text: "提示词展开预览" }),
        promptPreviewEl
      ]));
      const modeSeg = el(doc, "div", { class: "ekd-sd-seg", role: "group", "aria-label": "执行方式" }, [
        el(doc, "button", {
          type: "button",
          text: "新开会话",
          "aria-pressed": draft.mode === "new_session" ? "true" : "false",
          onClick: () => {
            if (draft.mode !== "new_session") clearWorkspaceConfirmation();
            draft.mode = "new_session";
            if (!draft.cwd) {
              draft.cwd = resolveDefaultCwd("", state.sessions, draft.sessionId, activeSessionId);
            }
            renderDialog();
            scheduleGitCheck(true);
          }
        }),
        el(doc, "button", {
          type: "button",
          text: "绑定已有会话",
          "aria-pressed": draft.mode === "bound_session" ? "true" : "false",
          onClick: () => {
            if (draft.mode !== "bound_session") clearWorkspaceConfirmation();
            draft.mode = "bound_session";
            renderDialog();
            scheduleGitCheck(true);
          }
        })
      ]);
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "执行方式" })]),
        modeSeg
      ]));
      let updateSessions = () => {
      };
      if (draft.mode === "new_session") {
        const canPickDirectory = typeof ctx.ui?.pickDirectory === "function" && !dirPickerUnavailable;
        const cwdInput = el(doc, "input", {
          type: "text",
          class: "ekd-sd-input",
          placeholder: "/path/to/project",
          "data-ekd-focus": "cwd",
          value: draft.cwd,
          onInput: (e) => {
            const nextCwd = e.target.value;
            if (nextCwd.trim() !== draft.cwd.trim()) {
              clearWorkspaceConfirmation();
            }
            cwdEditRevision += 1;
            draft.cwd = nextCwd;
            scheduleGitCheck(false);
          }
        });
        const pickBtn = canPickDirectory ? el(doc, "button", {
          type: "button",
          class: "ekd-sd-pick-btn",
          disabled: pickingDir || busy,
          onClick: async () => {
            if (pickingDir || busy) return;
            const revision = cwdEditRevision;
            pickingDir = true;
            dirPickerHint = "";
            renderDialog();
            try {
              const picked = await ctx.ui.pickDirectory({
                title: "选择定时任务工作目录",
                defaultPath: draft.cwd || void 0
              });
              if (!isMounted() || revision !== cwdEditRevision) return;
              if (typeof picked === "string" && picked.trim()) {
                if (picked.trim() !== draft.cwd.trim()) {
                  clearWorkspaceConfirmation();
                }
                draft.cwd = picked.trim();
              }
            } catch (err) {
              if (!isMounted()) return;
              const code = err && typeof err === "object" ? err.code : "";
              if (code === "PLUGIN_DIRECTORY_PICKER_UNAVAILABLE") {
                dirPickerUnavailable = true;
                dirPickerHint = "当前环境不支持访达目录选择器，请直接输入或粘贴项目路径。";
              } else {
                dirPickerHint = err instanceof Error ? err.message : String(err);
              }
            } finally {
              if (isMounted()) {
                pickingDir = false;
                renderDialog();
                scheduleGitCheck(true);
              }
            }
          }
        }, [
          makeSvg(doc, FOLDER_ICON, 14),
          pickingDir ? "选择中…" : "选择文件夹…"
        ]) : null;
        const archiveHint = el(doc, "p", { class: "ekd-sd-hint", "data-ekd-archive-hint": "true" });
        const updateArchiveHint = () => {
          archiveHint.textContent = draft.archiveOnRead ? "开启自动归档。运行记录标为已读后，归档对应会话。" : "关闭自动归档。运行记录标为已读后仍保留对应会话。";
        };
        updateArchiveHint();
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "项目目录" })]),
          el(doc, "div", { class: "ekd-sd-path-row" }, [cwdInput, pickBtn]),
          dirPickerHint ? el(doc, "p", { class: "ekd-sd-hint", text: dirPickerHint }) : !canPickDirectory ? el(doc, "p", { class: "ekd-sd-hint", text: "请输入或粘贴本机项目文件夹的绝对路径。" }) : null,
          el(doc, "label", { class: "ekd-sd-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch",
              class: "ekdp-p-switch",
              checked: draft.archiveOnRead,
              onChange: (e) => {
                draft.archiveOnRead = e.target.checked;
                updateArchiveHint();
              }
            }),
            "运行记录标为已读后，自动归档对应会话到官方「已归档的会话」"
          ]),
          el(doc, "p", {
            class: "ekd-sd-hint",
            text: "新开会话标题将自动加上「[定时] 」前缀；可随时关闭自动归档。"
          }),
          archiveHint
        ]));
      } else {
        const sessSelect = el(doc, "select", {
          class: "ekd-sd-select",
          onChange: (e) => {
            const nextSessionId = e.target.value;
            const found = state.sessions.find((s) => s.id === nextSessionId);
            const nextCwd = found?.cwd || "";
            if (draft.sessionId !== nextSessionId || nextCwd.trim() !== draft.cwd.trim()) {
              clearWorkspaceConfirmation();
            }
            draft.sessionId = nextSessionId;
            draft.cwd = nextCwd;
            scheduleGitCheck(true);
          }
        }, [
          el(doc, "option", { value: "", text: state.sessions.length ? "选择目标会话" : "当前没有可选会话" }),
          ...state.sessions.map((s) => el(doc, "option", {
            value: s.id,
            text: `${s.title || s.id}${s.cwd ? ` (${s.cwd})` : ""}`
          }))
        ]);
        sessSelect.value = draft.sessionId;
        updateSessions = () => {
          const options2 = [
            el(doc, "option", { value: "", text: state.sessions.length ? "选择目标会话" : "当前没有可选会话" }),
            ...state.sessions.map((session) => el(doc, "option", { value: session.id, text: `${session.title || session.id}${session.cwd ? ` (${session.cwd})` : ""}` }))
          ];
          if (draft.sessionId && !state.sessions.some((session) => session.id === draft.sessionId)) {
            options2.push(el(doc, "option", { value: draft.sessionId, text: draft.sessionId }));
          }
          sessSelect.replaceChildren(...options2);
          sessSelect.value = draft.sessionId;
        };
        bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "绑定会话" })]),
          sessSelect,
          el(doc, "p", { class: "ekd-sd-hint", text: "到点时该会话若正忙，最多等待 10 分钟，超时记为跳过。" })
        ]));
      }
      const modelSelect = el(doc, "select", {
        class: "ekd-sd-select",
        "data-ekd-model-select": "true",
        onChange: (e) => {
          draft.model = e.target.value;
          draft.effort = "";
          renderDialog();
        }
      });
      const effortSelect = el(doc, "select", {
        class: "ekd-sd-select",
        "data-ekd-effort-select": "true",
        onChange: (e) => {
          draft.effort = e.target.value;
        }
      });
      const syncModelAndEffortSelects = () => {
        const modelOptions = [
          el(doc, "option", { value: "", text: draft.mode === "bound_session" ? "跟随会话默认模型" : "使用客户端默认模型" }),
          ...state.models.map((model) => el(doc, "option", { value: model.id, text: formatModelOptionLabel(model) }))
        ];
        if (draft.model && !state.models.some((model) => model.id === draft.model)) {
          modelOptions.push(el(doc, "option", { value: draft.model, text: draft.model }));
        }
        modelSelect.replaceChildren(...modelOptions);
        modelSelect.value = draft.model;
        const currentModel = state.models.find((model) => model.id === draft.model) || null;
        const catalogReady = !catalogPending && !state.loadingModels && state.models.length > 0;
        const availableEfforts = effortOptionsForModel(currentModel);
        if (catalogReady && currentModel && draft.effort && !availableEfforts.some((option) => option.value === draft.effort)) {
          draft.effort = "";
        }
        if (availableEfforts.length > 0) {
          const effortOptions = availableEfforts.map((option) => el(doc, "option", { value: option.value, text: option.label }));
          if (draft.effort && !availableEfforts.some((option) => option.value === draft.effort)) {
            effortOptions.push(el(doc, "option", { value: draft.effort, text: draft.effort }));
          }
          effortSelect.replaceChildren(...effortOptions);
          effortSelect.value = draft.effort;
          effortSelect.disabled = false;
        } else if (draft.effort) {
          effortSelect.replaceChildren(el(doc, "option", {
            value: draft.effort,
            text: catalogPending || state.loadingModels ? `${draft.effort}（加载模型列表中…）` : draft.effort
          }));
          effortSelect.value = draft.effort;
          effortSelect.disabled = true;
        } else {
          effortSelect.replaceChildren(el(doc, "option", {
            value: "",
            text: (catalogPending || state.loadingModels) && draft.model ? "正在加载模型推理选项…" : "当前模型无推理强度选项"
          }));
          effortSelect.value = "";
          effortSelect.disabled = true;
        }
      };
      syncModelAndEffortSelects();
      refreshDialogCatalog = () => {
        updateSessions();
        syncModelAndEffortSelects();
      };
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-grid2" }, [
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "模型" })]),
          modelSelect
        ]),
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "推理强度" })]),
          effortSelect
        ])
      ]));
      const permSelect = el(doc, "select", {
        class: "ekd-sd-select",
        onChange: (e) => {
          const nextPermissionMode = e.target.value;
          if (nextPermissionMode !== draft.permissionMode) {
            clearWorkspaceConfirmation();
          }
          draft.permissionMode = nextPermissionMode;
          renderDialog();
          scheduleGitCheck(true);
        }
      }, PERMISSION_MODES.map((m) => el(doc, "option", { value: m.value, text: m.label })));
      permSelect.value = draft.permissionMode;
      const permNote = getPermissionMode(draft.permissionMode)?.note || "";
      const buildYoloNodes = () => {
        if (!requiresWorkspaceProtection(draft.permissionMode)) return [];
        if (workspace.pending()) return [el(doc, "p", { class: "ekd-sd-hint", text: "正在检查项目目录的 Git 工作区状态…" })];
        const status = workspace.status();
        if (!status) return [];
        const scope = currentConfirmationScope();
        const modeLabel = `${getPermissionMode(scope.permissionMode)?.label || scope.permissionMode}模式`;
        if (status.kind === "clean") return [];
        if (status.kind === "outside-git") return [el(doc, "p", { class: "ekd-sd-hint", text: "当前目录未检测到 Git 工作区。" })];
        const dirty = status.kind === "dirty";
        const sample = Array.isArray(status.sample) ? status.sample.join("\n") : "";
        return [el(doc, "div", { class: "ekd-sd-warn", "data-ekd-yolo-dirty": "true", role: "alert" }, [
          el(doc, "div", { text: dirty ? `项目目录是 Git 仓库，且当前存在 ${Math.max(1, Number(status.dirtyCount || 0))} 处未提交改动。${modeLabel}可能修改或覆盖这些文件。` : `未知工作区状态。${status.error || "无法确认目录状态"}，请核对目录并确认风险。` }),
          sample ? el(doc, "pre", { class: "ekd-sd-warn-sample", text: sample }) : null,
          el(doc, "label", { class: "ekd-sd-check" }, [
            el(doc, "input", {
              type: "checkbox",
              checked: isWorkspaceConfirmed(scope, status),
              "data-ekd-confirm-dirty-yolo": "true",
              onChange: (e) => {
                confirmedWorkspace = e.target.checked ? { ...scope, risk: workspaceRiskKey(status) } : null;
                draft.confirmDirtyYolo = Boolean(e.target.checked);
                errorMsg = "";
                errorNode.textContent = "";
                errorNode.hidden = true;
              }
            }),
            dirty ? `确认在有未提交改动的目录中使用${modeLabel}` : `确认在未知工作区状态下使用${modeLabel}`
          ])
        ])];
      };
      const yoloRegion = el(doc, "div", {
        "data-ekd-yolo-region": "true",
        ...options?.focusYoloRisk ? { "data-ekd-focus-yolo-risk": "true" } : {}
      });
      const focusYoloConfirmationIfNeeded = () => {
        if (!pendingFocusYoloRisk || !yoloRegion.isConnected) return;
        const confirmCheckbox = yoloRegion.querySelector?.("[data-ekd-confirm-dirty-yolo]");
        if (confirmCheckbox) {
          yoloRegion.scrollIntoView?.({ block: "center" });
          confirmCheckbox.focus?.();
          pendingFocusYoloRisk = false;
        }
      };
      const rebuildYoloRegion = () => {
        yoloRegion.replaceChildren(...buildYoloNodes());
        focusYoloConfirmationIfNeeded();
      };
      rebuildYoloRegion();
      refreshYoloRegion = () => {
        if (!yoloRegion.isConnected) return;
        rebuildYoloRegion();
      };
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "权限模式" })]),
        permSelect,
        el(doc, "p", { class: "ekd-sd-hint", text: permNote }),
        yoloRegion
      ]));
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-grid2" }, [
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "单次超时（分钟）" })]),
          el(doc, "input", {
            type: "number",
            min: "1",
            max: "1440",
            class: "ekd-sd-input",
            style: "font-variant-numeric:tabular-nums",
            "aria-label": "单次超时（分钟）",
            "data-ekd-focus": "timeout",
            value: String(draft.timeoutMinutes),
            onInput: (e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(parsed) && parsed >= 1) draft.timeoutMinutes = Math.min(1440, parsed);
            }
          }),
          el(doc, "p", { class: "ekd-sd-hint", text: "默认 30 分钟；超时将自动中止任务并记为失败。" })
        ]),
        el(doc, "div", { class: "ekd-sd-field" }, [
          el(doc, "label", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "最大回合数" })]),
          el(doc, "input", {
            type: "number",
            min: "0",
            max: "500",
            class: "ekd-sd-input",
            style: "font-variant-numeric:tabular-nums",
            "aria-label": "最大回合数",
            "data-ekd-focus": "maxTurns",
            value: String(draft.maxTurns),
            onInput: (e) => {
              const parsed = Number.parseInt(e.target.value, 10);
              if (Number.isFinite(parsed) && parsed >= 0) draft.maxTurns = Math.min(500, parsed);
            }
          }),
          el(doc, "p", { class: "ekd-sd-hint", text: "0 表示不限；达到上限后自动中止并记为失败。" })
        ])
      ]));
      const previewTextEl = el(doc, "span", { "data-ekd-preview-text": "true", text: formatSchedulePreview(draft) });
      const nextRunEl = el(doc, "span", {
        class: "ekd-sd-hint",
        "data-ekd-next-run": "true",
        text: previewNextRun(draft)
      });
      function previewNextRun(value) {
        const rule = buildScheduleRule(value);
        const next = estimateNextRun({ ...value, times: rule.times, daysOfMonth: rule.daysOfMonth });
        if (!next) return value.scheduleKind === "once" && value.date ? "这次执行时间已过或日期无效，请选择将来的时间。" : "当前计划没有下一次执行，请检查时间与有效期。";
        return `预计下次执行 ${formatDateTime(next.toISOString())}（估算，保存后按实际计划为准）`;
      }
      const previewBar = el(doc, "div", { class: "ekd-sd-preview", role: "status", "aria-live": "polite" }, [
        makeSvg(doc, SCHEDULER_ICON, 15),
        previewTextEl,
        nextRunEl
      ]);
      const updatePreview = () => {
        previewTextEl.textContent = formatSchedulePreview(draft);
        nextRunEl.textContent = previewNextRun(draft);
        const live = dialog.querySelector("[data-ekd-preview-text]");
        if (live && live !== previewTextEl) live.textContent = previewTextEl.textContent;
        const liveNext = dialog.querySelector("[data-ekd-next-run]");
        if (liveNext && liveNext !== nextRunEl) liveNext.textContent = nextRunEl.textContent;
      };
      const tabItems = [...SCHEDULE_TABS];
      if (LEGACY_SCHEDULE_LABELS[draft.scheduleKind]) {
        tabItems.push({ value: draft.scheduleKind, label: LEGACY_SCHEDULE_LABELS[draft.scheduleKind] });
      }
      const freqTabs = el(doc, "div", { class: "ekd-sd-freq-seg", role: "group", "aria-label": "执行频率" }, tabItems.map(
        (item) => el(doc, "button", {
          type: "button",
          class: "ekd-sd-freq-btn",
          text: item.label,
          "aria-pressed": draft.scheduleKind === item.value ? "true" : "false",
          onClick: () => {
            switchScheduleKind(draft, item.value);
            renderDialog();
          }
        })
      ));
      const schedDetails = [];
      if (draft.scheduleKind === "daily" || draft.scheduleKind === "weekdays") {
        const quickChips = QUICK_TIMES.map((t) => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          }
        }));
        schedDetails.push(el(doc, "div", { class: "ekd-sd-subblock" }, [
          el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
          el(doc, "div", { class: "ekd-sd-time-row" }, [
            createTimePicker(draft.time, (next) => {
              draft.time = next;
              renderDialog();
            }),
            el(doc, "div", { class: "ekd-sd-chips" }, quickChips)
          ])
        ]));
      } else if (draft.scheduleKind === "weekly") {
        const quickChips = QUICK_TIMES.map((t) => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          }
        }));
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "重复星期" }),
            createWeekdayPicker({ allowEmpty: false })
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(draft.time, (next) => {
                draft.time = next;
                renderDialog();
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, quickChips)
            ])
          ])
        );
      } else if (draft.scheduleKind === "times") {
        const currentTimes = parseTimesList(draft.timesText);
        const timeTagNodes = currentTimes.map((t) => el(doc, "span", { class: "ekd-sd-time-tag" }, [
          t,
          el(doc, "button", {
            type: "button",
            class: "ekd-sd-time-remove",
            "aria-label": `移除 ${t}`,
            text: "×",
            onClick: () => {
              const next = currentTimes.filter((item) => item !== t);
              draft.timesText = next.join(", ");
              renderDialog();
            }
          })
        ]));
        const multiQuickChips = QUICK_MULTI_TIMES.map((t) => {
          const exists = currentTimes.includes(t);
          return el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: t,
            "aria-pressed": exists ? "true" : "false",
            onClick: () => {
              const next = exists ? currentTimes.filter((item) => item !== t) : parseTimesList([...currentTimes, t]);
              draft.timesText = next.join(", ");
              renderDialog();
            }
          });
        });
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "已添加时点" }),
            currentTimes.length ? el(doc, "div", { class: "ekd-sd-times-list" }, timeTagNodes) : el(doc, "p", { class: "ekd-sd-hint", text: "暂未添加执行时点，请在下方选择并添加。" })
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "添加时点" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(pendingTime, (next) => {
                pendingTime = next;
              }),
              el(doc, "button", {
                type: "button",
                class: "ekd-sd-btn",
                text: "+ 添加时点",
                onClick: () => {
                  const next = parseTimesList([...currentTimes, pendingTime]);
                  draft.timesText = next.join(", ");
                  renderDialog();
                }
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, multiQuickChips)
            ])
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "星期筛选（可选）" }),
            createWeekdayPicker({ allowEmpty: true }),
            el(doc, "p", {
              class: "ekd-sd-hint",
              text: draft.weekdays.length === 0 ? "不限星期（每天按上述时点运行）" : "仅在所选星期按上述时点运行"
            })
          ])
        );
      } else if (draft.scheduleKind === "interval") {
        const unitSel = el(doc, "select", {
          class: "ekd-sd-select",
          style: "width:96px",
          onChange: (e) => {
            const nextUnit = e.target.value === "hours" ? "hours" : "minutes";
            const curVal = Math.max(1, Number.parseInt(String(draft.intervalValue || 1), 10) || 1);
            if (draft.intervalUnit !== nextUnit) {
              if (nextUnit === "hours") {
                draft.intervalValue = curVal >= 60 && curVal % 60 === 0 ? curVal / 60 : Math.max(1, Math.round(curVal / 60));
              } else {
                draft.intervalValue = curVal * 60;
              }
              draft.intervalUnit = nextUnit;
            }
            renderDialog();
          }
        }, [
          el(doc, "option", { value: "minutes", text: "分钟" }),
          el(doc, "option", { value: "hours", text: "小时" })
        ]);
        unitSel.value = draft.intervalUnit;
        const presetChips = INTERVAL_PRESETS.map((preset) => {
          const active = Number(draft.intervalValue) === preset.value && draft.intervalUnit === preset.unit;
          return el(doc, "button", {
            type: "button",
            class: "ekd-sd-chip",
            text: preset.label,
            "aria-pressed": active ? "true" : "false",
            onClick: () => {
              draft.intervalValue = preset.value;
              draft.intervalUnit = preset.unit;
              renderDialog();
            }
          });
        });
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "间隔周期" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              el(doc, "span", { text: "每隔" }),
              el(doc, "input", {
                type: "number",
                min: "1",
                class: "ekd-sd-input",
                style: "width:90px;font-variant-numeric:tabular-nums",
                value: String(draft.intervalValue),
                onInput: (e) => {
                  draft.intervalValue = Math.max(1, Number.parseInt(e.target.value, 10) || 1);
                  updatePreview();
                }
              }),
              unitSel,
              el(doc, "div", { class: "ekd-sd-chips" }, presetChips)
            ])
          ]),
          el(doc, "label", { class: "sched-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch",
              class: "ekdp-p-switch",
              checked: draft.testMode,
              onChange: (e) => {
                draft.testMode = e.target.checked;
                updatePreview();
              }
            }),
            "测试模式（允许低至每 1 分钟运行一次，建议仅用于短期验证）"
          ])
        );
      } else if (draft.scheduleKind === "once") {
        const todayStr = localDateOffset(0);
        const tomorrowStr = localDateOffset(1);
        const quickChips = QUICK_TIMES.map((t) => el(doc, "button", {
          type: "button",
          class: "ekd-sd-chip",
          text: t,
          "aria-pressed": normalizeClock(draft.time) === t ? "true" : "false",
          onClick: () => {
            draft.time = t;
            renderDialog();
          }
        }));
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行日期" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              el(doc, "input", {
                type: "date",
                class: "ekd-sd-input",
                style: "width:168px",
                value: draft.date,
                onInput: (e) => {
                  draft.date = e.target.value;
                  updatePreview();
                }
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, [
                el(doc, "button", {
                  type: "button",
                  class: "ekd-sd-chip",
                  text: "今天",
                  "aria-pressed": draft.date === todayStr ? "true" : "false",
                  onClick: () => {
                    draft.date = todayStr;
                    renderDialog();
                  }
                }),
                el(doc, "button", {
                  type: "button",
                  class: "ekd-sd-chip",
                  text: "明天",
                  "aria-pressed": draft.date === tomorrowStr ? "true" : "false",
                  onClick: () => {
                    draft.date = tomorrowStr;
                    renderDialog();
                  }
                })
              ])
            ])
          ]),
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "执行时间" }),
            el(doc, "div", { class: "ekd-sd-time-row" }, [
              createTimePicker(draft.time, (next) => {
                draft.time = next;
                renderDialog();
              }),
              el(doc, "div", { class: "ekd-sd-chips" }, quickChips)
            ])
          ])
        );
      } else if (draft.scheduleKind === "hourly") {
        schedDetails.push(el(doc, "div", { class: "ekd-sd-row" }, [
          el(doc, "span", { text: "每小时第" }),
          el(doc, "input", {
            type: "number",
            min: "0",
            max: "59",
            class: "ekd-sd-input",
            style: "width:84px;font-variant-numeric:tabular-nums",
            value: String(draft.minute),
            onInput: (e) => {
              draft.minute = Number.parseInt(e.target.value, 10) || 0;
              updatePreview();
            }
          }),
          el(doc, "span", { text: "分执行" })
        ]));
      } else if (draft.scheduleKind === "monthly") {
        schedDetails.push(
          el(doc, "div", { class: "ekd-sd-grid2" }, [
            el(doc, "input", {
              type: "text",
              class: "ekd-sd-input",
              placeholder: "每月几号，如 1, 15, 31",
              "data-ekd-focus": "days",
              value: draft.daysText,
              onInput: (e) => {
                draft.daysText = e.target.value;
                updatePreview();
              }
            }),
            createTimePicker(draft.time, (next) => {
              draft.time = next;
              renderDialog();
            })
          ]),
          el(doc, "label", { class: "sched-check" }, [
            el(doc, "input", {
              type: "checkbox",
              role: "switch",
              class: "ekdp-p-switch",
              checked: draft.lastDay,
              onChange: (e) => {
                draft.lastDay = e.target.checked;
                updatePreview();
              }
            }),
            "包含每月最后一天（自动适配 28/29/30/31 日）"
          ])
        );
      }
      const syncDateClearButtons = () => {
        startClearBtn.disabled = !draft.startDate;
        endClearBtn.disabled = !draft.endDate;
      };
      const startDateInput = el(doc, "input", {
        type: "date",
        class: "ekd-sd-input",
        "data-ekd-focus": "startDate",
        value: draft.startDate,
        onInput: (e) => {
          draft.startDate = e.target.value;
          syncDateClearButtons();
          updatePreview();
        },
        onChange: (e) => {
          draft.startDate = e.target.value;
          syncDateClearButtons();
          updatePreview();
        }
      });
      const endDateInput = el(doc, "input", {
        type: "date",
        class: "ekd-sd-input",
        "data-ekd-focus": "endDate",
        value: draft.endDate,
        onInput: (e) => {
          draft.endDate = e.target.value;
          syncDateClearButtons();
          updatePreview();
        },
        onChange: (e) => {
          draft.endDate = e.target.value;
          syncDateClearButtons();
          updatePreview();
        }
      });
      const startClearBtn = el(doc, "button", {
        type: "button",
        class: "ekd-sd-mini-btn",
        text: "清空",
        disabled: !draft.startDate,
        onClick: () => {
          draft.startDate = "";
          startDateInput.value = "";
          syncDateClearButtons();
          updatePreview();
        }
      });
      const endClearBtn = el(doc, "button", {
        type: "button",
        class: "ekd-sd-mini-btn",
        text: "清空",
        disabled: !draft.endDate,
        onClick: () => {
          draft.endDate = "";
          endDateInput.value = "";
          syncDateClearButtons();
          updatePreview();
        }
      });
      if (draft.scheduleKind !== "once") {
        schedDetails.push(el(doc, "div", { class: "ekd-sd-validity" }, [
          el(doc, "div", { class: "ekd-sd-subblock" }, [
            el(doc, "span", { class: "ekd-sd-sublabel", text: "有效期范围（可选）" }),
            el(doc, "p", { class: "ekd-sd-hint", text: "留空表示保存后立即开始、按上述周期长期生效；仅在需要限定起止日期时填写" })
          ]),
          el(doc, "div", { class: "ekd-sd-grid2" }, [
            el(doc, "div", { class: "ekd-sd-field" }, [
              el(doc, "span", { class: "ekd-sd-hint", text: "开始日期" }),
              el(doc, "div", { class: "ekd-sd-date-wrap" }, [
                startDateInput,
                startClearBtn
              ])
            ]),
            el(doc, "div", { class: "ekd-sd-field" }, [
              el(doc, "span", { class: "ekd-sd-hint", text: "结束日期" }),
              el(doc, "div", { class: "ekd-sd-date-wrap" }, [
                endDateInput,
                endClearBtn
              ])
            ])
          ])
        ]));
      }
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "执行频率（按本机时区计算）" })]),
        el(doc, "div", { class: "ekd-sd-sched-card" }, [
          previewBar,
          freqTabs,
          ...schedDetails
        ])
      ]));
      const missedSeg = el(doc, "div", { class: "ekd-sd-seg", role: "group", "aria-label": "错过的运行" }, [
        el(doc, "button", {
          type: "button",
          text: "合并补跑一次（默认）",
          "aria-pressed": draft.missedPolicy === "catchup" ? "true" : "false",
          onClick: () => {
            draft.missedPolicy = "catchup";
            renderDialog();
          }
        }),
        el(doc, "button", {
          type: "button",
          text: "跳过",
          "aria-pressed": draft.missedPolicy === "skip" ? "true" : "false",
          onClick: () => {
            draft.missedPolicy = "skip";
            renderDialog();
          }
        })
      ]);
      bodyChildren.push(el(doc, "div", { class: "ekd-sd-field" }, [
        el(doc, "div", { class: "ekd-sd-label" }, [el(doc, "strong", { text: "客户端离线时错过的运行" })]),
        missedSeg
      ]));
      const errorNode = el(doc, "div", {
        class: "ekd-sd-error",
        role: "alert",
        "data-ekd-dialog-error": "true",
        text: errorMsg
      });
      errorNode.hidden = !errorMsg;
      bodyChildren.push(errorNode);
      async function submit(andRunNow) {
        if (busy) return;
        busy = true;
        errorMsg = "";
        const scope = currentConfirmationScope();
        const checkedCwd = scope.cwd;
        const permissionMode = scope.permissionMode;
        const needsWorkspaceCheck = requiresWorkspaceProtection(permissionMode);
        let startingRun = false;
        try {
          const result = needsWorkspaceCheck ? await workspace.ensure(checkedCwd, { revalidate: true }) : null;
          if (!isMounted()) return;
          const nextScope = currentConfirmationScope();
          if (scope.permissionMode !== nextScope.permissionMode || scope.mode !== nextScope.mode || scope.sessionId !== nextScope.sessionId || needsWorkspaceCheck && (!result || result.cwd !== nextScope.cwd)) {
            throw new Error("项目目录或权限在检查期间发生变化，请再次保存。");
          }
          const needsConfirmation = requiresWorkspaceConfirmation(result?.status);
          const confirmed = needsConfirmation && isWorkspaceConfirmed(scope, result.status);
          if (needsConfirmation && !confirmed) {
            throw new Error(result.status.kind === "dirty" ? "项目目录存在未提交的 Git 改动，请先清理工作区或勾选上方风险确认后再保存。" : "未知工作区状态，请勾选上方风险确认后再保存或试运行。");
          }
          renderDialog();
          const timeoutMinutes = Math.max(1, Math.min(1440, Number.parseInt(String(draft.timeoutMinutes || 30), 10) || 30));
          const maxTurns = Math.max(0, Math.min(500, Number.parseInt(String(draft.maxTurns ?? 0), 10) || 0));
          const payload = {
            id: draft.id || void 0,
            name: draft.name,
            prompt: draft.prompt,
            cwd: needsWorkspaceCheck ? checkedCwd : draft.cwd,
            mode: draft.mode,
            sessionId: draft.mode === "bound_session" ? draft.sessionId : "",
            model: draft.model,
            effort: draft.effort,
            permissionMode: draft.permissionMode,
            missedPolicy: draft.missedPolicy,
            archiveOnRead: draft.mode === "new_session" ? Boolean(draft.archiveOnRead) : false,
            timeoutMinutes,
            maxTurns,
            confirmDirtyYolo: Boolean(confirmed),
            enabled: draft.enabled,
            schedule: buildScheduleRule(draft)
          };
          const saved = await ctx.core.request("schedule.save", payload);
          if (saved?.id) draft.id = saved.id;
          if (!isMounted()) return;
          if (andRunNow) {
            if (!saved?.id) throw new Error("任务已保存，但未取得任务编号，无法立即试运行。");
            startingRun = true;
            await ctx.core.request("schedule.runNow", { id: saved.id });
            state.activeTab = "runs";
          }
          if (isMounted()) closeDialog();
          await refreshAll();
        } catch (error) {
          if (!isMounted()) return;
          const detail = error instanceof Error ? error.message : String(error);
          const status = Number(error?.status || error?.statusCode || 0);
          errorMsg = startingRun && (status >= 500 || !status) ? `任务已保存，试运行送达状态未知。请先查看运行记录。${detail}` : startingRun ? `任务已保存，试运行请求被拒绝。${detail}` : detail;
          busy = false;
          renderDialog();
        }
      }
      const head = el(doc, "div", { class: "ekd-sd-head" }, [
        el(doc, "div", {}, [
          el(doc, "h2", { text: draft.id ? "编辑定时任务" : "新建定时任务" }),
          el(doc, "p", { text: "仅在官方客户端已打开并连接时自动执行。" })
        ]),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-close",
          "aria-label": "关闭对话框",
          onClick: closeDialog
        }, [makeSvg(doc, "M18 6 6 18M6 6l12 12", 16)])
      ]);
      const foot = el(doc, "div", { class: "ekd-sd-foot" }, [
        el(doc, "span", {
          class: "ekd-sd-foot-note",
          text: state.kapConnected ? "建议先用低频配置「立即试运行」一次，确认输出与权限符合预期。" : "客户端未连接，可先保存任务。打开官方客户端并保持登录后再试运行。"
        }),
        el(doc, "button", { type: "button", class: "ekd-sd-btn", text: "取消", disabled: busy, onClick: closeDialog }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-btn",
          text: busy ? "执行中…" : "立即试运行",
          // 核心只在 KAP 连通时执行任务；离线状态下点了也只会失败，
          // 所以直接禁用并把原因写在提示里。
          disabled: busy || !state.kapConnected,
          title: state.kapConnected ? "" : "客户端未连接，无法执行任务。请打开官方客户端并保持登录后再试运行。",
          onClick: () => void submit(true)
        }),
        el(doc, "button", {
          type: "button",
          class: "ekd-sd-btn primary",
          text: busy ? "保存中…" : "保存",
          disabled: busy,
          onClick: () => void submit(false)
        })
      ]);
      const previousBody = dialog.querySelector && typeof dialog.querySelector === "function" ? dialog.querySelector(".ekd-sd-body") : dialogBody;
      const focusState = captureFocus(previousBody);
      const body = el(doc, "div", { class: "ekd-sd-body" }, bodyChildren);
      dialogBody = body;
      dialog.replaceChildren(head, body, foot);
      restoreFocus(body, focusState);
    }
    const stopTheme = observeTheme(ctx, dialog);
    dialogCleanup = () => {
      stopTheme();
      workspace.dispose();
    };
    renderDialog();
    dialog.addEventListener("close", closeDialog);
    doc.body.append(dialog);
    dialogEl = dialog;
    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "true");
    }
    if (requiresWorkspaceProtection(draft.permissionMode)) scheduleGitCheck(true);
    const originalCwd = effectiveYoloCwd();
    void Promise.all([refreshSessions(), refreshModels()]).finally(() => {
      catalogPending = false;
      if (!isMounted()) return;
      refreshDialogCatalog?.();
      if (effectiveYoloCwd() !== originalCwd && draft.mode === "bound_session") scheduleGitCheck(true);
    });
  }
  return { open: openTaskDialog, dispose() {
    closeDialog();
    dialogStyleEl?.remove();
    dialogStyleEl = null;
  } };
}

// plugins/scheduler-src/src/ui/guardrails.js
function createGuardrails(doc, state, ctx, notify, refreshAll) {
  let guardrailsDraft = null;
  let maxConcurrentEdited = false;
  let minQuotaEdited = false;
  let saving = false;
  const edit = () => {
    guardrailsDraft = { maxConcurrent: concurrent.value, minQuotaPercent: quota.value };
    state.prefsNotice = "";
    update();
  };
  const concurrent = el(doc, "input", {
    type: "number",
    min: "1",
    max: "10",
    class: "sched-input",
    "aria-label": "全局并发上限",
    onInput: () => {
      maxConcurrentEdited = true;
      edit();
    }
  });
  const quota = el(doc, "input", {
    type: "number",
    min: "0",
    max: "95",
    class: "sched-input",
    "aria-label": "额度跳过阈值（%）",
    onInput: () => {
      minQuotaEdited = true;
      edit();
    }
  });
  const notice = el(doc, "span", { class: "sched-prefs-notice", role: "status" });
  const save = el(doc, "button", { type: "button", class: "sched-btn", text: "保存护栏", onClick: async () => {
    if (saving) return;
    saving = true;
    update();
    const draft = guardrailsDraft;
    try {
      await ctx.core.request("schedule.prefs", {
        maxConcurrent: Math.max(1, Math.min(10, Number(concurrent.value) || 2)),
        minQuotaPercent: Math.max(0, Math.min(95, Number(quota.value) || 0))
      });
      if (draft === guardrailsDraft) {
        state.prefsNotice = "已保存";
        guardrailsDraft = null;
        maxConcurrentEdited = false;
        minQuotaEdited = false;
      }
      await refreshAll();
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      notify();
    } finally {
      saving = false;
      update();
    }
  } });
  const node = el(doc, "div", { class: "sched-guardrails-bar", "data-ekd-global-guardrails": "true" }, [
    el(doc, "div", { class: "sched-guardrails-group" }, [
      el(doc, "strong", { class: "sched-guardrails-title", text: "全局护栏" }),
      el(doc, "label", { class: "sched-guardrail-item" }, ["并发上限", concurrent]),
      el(doc, "label", { class: "sched-guardrail-item" }, ["额度低于", quota, "% 时跳过（0 为关闭）"])
    ]),
    el(doc, "div", { class: "sched-guardrails-group" }, [notice, save])
  ]);
  function update() {
    if (!maxConcurrentEdited) concurrent.value = String(state.prefs.maxConcurrent);
    if (!minQuotaEdited) quota.value = String(state.prefs.minQuotaPercent);
    notice.textContent = state.prefsNotice;
    save.disabled = saving;
  }
  return { node, update };
}

// plugins/scheduler-src/src/ui/task-list.js
function renderTaskList(cards, tasks, createCard) {
  return tasks.map((task) => {
    let card = cards.get(task.id);
    if (!card) {
      card = createCard(task);
      cards.set(task.id, card);
    }
    card.update(task);
    return card.node;
  });
}

// plugins/scheduler-src/src/ui/run-card.js
var openingRunsByState = /* @__PURE__ */ new WeakMap();
var getOpeningRuns = (state) => openingRunsByState.get(state) || openingRunsByState.set(state, /* @__PURE__ */ new Set()).get(state);
var formatErr = (err) => (err instanceof Error ? err.message : typeof err === "string" ? err : typeof err?.message === "string" ? err.message : "").trim();
var getFailure = (res) => res === false ? "返回失败" : res && typeof res === "object" && (res.ok === false || res.success === false || res.error) ? formatErr(res.error) || formatErr(res) || "返回失败" : "";
var openErr = (err, unread) => `无法打开会话${err ? `（${err}）` : ""}${unread ? "，已保留未读状态" : ""}，请查看运行记录。`;
var markReadErr = (err) => `会话已打开，但标记已读失败${err ? `（${err}）` : ""}，未读状态可能尚未更新，请查看运行记录。`;
function renderRunCard(doc, run, { ctx, state, refreshAll, notify, closeMainArea }) {
  const statusLabel = RUN_STATUS_LABELS[run.status] || run.status;
  let pillClass = "sched-pill";
  if (run.status === "completed") pillClass += " ok";
  else if (run.status === "awaiting_approval") pillClass += " warn";
  else if (run.status === "failed") pillClass += " danger";
  else if (run.status === "skipped" && (run.failureKind === "quota_insufficient" || run.failureKind === "concurrency_limit" || run.failureKind === "busy_timeout")) pillClass += " warn";
  else if (run.status === "running" || run.status === "queued") pillClass += " accent";
  const failureLabel = run.failureKind ? FAILURE_KIND_LABELS[run.failureKind] || run.failureKind : "";
  const failurePill = failureLabel ? el(doc, "span", {
    class: `sched-pill ${run.status === "failed" ? "danger" : "warn"}`,
    text: failureLabel
  }) : null;
  const archivedPill = run.archived ? el(doc, "span", { class: "sched-pill ok", text: "已归档" }) : null;
  const meta = [
    el(doc, "div", {}, [
      el(doc, "strong", { text: "开始时间：" }),
      formatDateTime(run.startedAt),
      run.finishedAt ? ` → ${formatDateTime(run.finishedAt)}` : ""
    ])
  ];
  if (run.sessionTitle) {
    meta.push(el(doc, "div", {}, [el(doc, "strong", { text: "会话：" }), run.sessionTitle]));
  }
  if (run.message) {
    meta.push(el(doc, "div", {}, [el(doc, "strong", { text: "说明：" }), run.message]));
  }
  if (run.archiveError) {
    meta.push(el(doc, "div", { class: "sched-meta-warn", text: run.archiveError }));
  }
  if (run.status === "awaiting_approval") {
    meta.push(el(doc, "div", { class: "sched-meta-warn", text: "等待人工批准：请点击「打开会话」前往处理。" }));
  }
  const openingRuns = getOpeningRuns(state);
  const actions = [];
  if (run.sessionId) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn primary",
      text: "打开会话",
      disabled: openingRuns.has(run.id),
      onClick: async (event) => {
        if (openingRuns.has(run.id)) return;
        openingRuns.add(run.id);
        const btn = event?.currentTarget;
        if (btn) btn.disabled = true;
        let errorText = "";
        let opened = false;
        try {
          if (typeof ctx?.sessions?.open !== "function") errorText = openErr("打开功能不可用", run.unread);
          else {
            const fail = getFailure(await ctx.sessions.open(run.sessionId));
            if (fail) errorText = openErr(fail, run.unread);
            else opened = true;
          }
          if (opened && run.unread) {
            try {
              const fail = getFailure(await ctx.core.request("schedule.markRead", { id: run.id, read: true, archive: false }));
              if (fail) errorText = markReadErr(fail);
            } catch (error) {
              errorText = markReadErr(formatErr(error));
            }
          }
          if (opened && !errorText) {
            closeMainArea();
            await refreshAll();
          }
        } catch (error) {
          errorText = opened ? formatErr(error) || String(error) : openErr(formatErr(error), run.unread);
        } finally {
          openingRuns.delete(run.id);
          if (btn) btn.disabled = false;
        }
        if (errorText) {
          state.error = errorText;
          notify();
        }
      }
    }));
  }
  if (run.unread) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn",
      text: "标为已读",
      onClick: async () => {
        try {
          const res = await ctx.core.request("schedule.markRead", { id: run.id, read: true });
          await refreshAll();
          if (res?.archiveError) {
            state.error = res.archiveError;
            notify();
          }
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          notify();
        }
      }
    }));
  }
  if (run.mode === "new_session" && run.sessionId && !run.archived) {
    actions.push(el(doc, "button", {
      type: "button",
      class: "sched-btn",
      text: "归档会话",
      onClick: async () => {
        try {
          await ctx.core.request("schedule.archiveRun", { id: run.id });
          await refreshAll();
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          notify();
        }
      }
    }));
  }
  const highlighted = Boolean(state.highlightRunId && state.highlightRunId === run.id);
  return el(doc, "div", {
    class: `sched-card${run.unread ? " unread" : ""}${highlighted ? " highlighted" : ""}`,
    "data-ekd-run-id": run.id
  }, [
    el(doc, "div", { class: "sched-card-top" }, [
      run.unread ? el(doc, "span", { class: "sched-unread-dot", title: "未读" }) : null,
      el(doc, "span", { class: "sched-card-title", text: run.taskName }),
      el(doc, "span", { class: "sched-pill", text: TRIGGER_LABELS[run.triggerKind] || run.triggerKind }),
      el(doc, "span", { class: pillClass, text: statusLabel }),
      failurePill,
      archivedPill
    ]),
    el(doc, "div", { class: "sched-meta" }, meta),
    actions.length ? el(doc, "div", { class: "sched-actions" }, actions) : null
  ]);
}

// plugins/scheduler-src/src/ui/main-view.js
function renderMainArea(element, { ctx, state, notify, listeners, card, refreshSessions, refreshAll, closeMainArea, openTaskDialog }) {
  const doc = element.ownerDocument;
  const { shell, dispose } = mountShell(ctx, element);
  const heading = el(doc, "div", {});
  const bannersSlot = el(doc, "div", {});
  const body = el(doc, "div", { class: "sched-body" });
  shell.replaceChildren(heading, bannersSlot, body);
  const taskCards = /* @__PURE__ */ new Map();
  const runCards = /* @__PURE__ */ new Map();
  const guardrails = createGuardrails(doc, state, ctx, notify, refreshAll);
  const draw = () => {
    const head = el(doc, "div", { class: "sched-head" }, [
      el(doc, "div", { class: "sched-head-main" }, [
        el(doc, "div", { class: "sched-head-title-row" }, [
          el(doc, "h2", { class: "sched-title", text: "定时任务" })
        ]),
        el(doc, "p", {
          class: "sched-subtitle",
          text: "让一件重复做的事每天或每周自己跑。"
        })
      ]),
      el(doc, "div", { class: "sched-head-actions" }, [
        el(doc, "button", { type: "button", class: "sched-btn", onClick: () => void refreshAll() }, [
          makeSvg(doc, REFRESH_ICON, 13),
          "刷新"
        ]),
        el(doc, "button", { type: "button", class: "sched-btn primary", text: "+ 新建任务", onClick: () => openTaskDialog() }),
        el(doc, "button", {
          type: "button",
          class: "sched-btn quiet",
          "aria-label": "返回聊天",
          onClick: closeMainArea
        }, [
          makeSvg(doc, BACK_ICON, 13),
          "返回聊天"
        ])
      ])
    ]);
    const tabs = el(doc, "div", { class: "sched-tabs", role: "tablist" }, [
      el(doc, "button", {
        type: "button",
        class: "sched-tab",
        role: "tab",
        "aria-selected": state.activeTab === "tasks" ? "true" : "false",
        onClick: () => {
          state.activeTab = "tasks";
          draw();
        }
      }, [
        "任务",
        state.loading ? null : el(doc, "span", { class: "sched-badge", text: String(state.tasks.length) })
      ]),
      el(doc, "button", {
        type: "button",
        class: "sched-tab",
        role: "tab",
        "aria-selected": state.activeTab === "runs" ? "true" : "false",
        onClick: () => {
          state.activeTab = "runs";
          draw();
        }
      }, [
        "运行记录",
        state.unreadCount > 0 ? el(doc, "span", { class: "sched-badge unread", text: String(state.unreadCount) }) : null
      ])
    ]);
    const banners = [];
    if (!state.loading && state.kapConnected === false) {
      banners.push(el(doc, "div", {
        class: "sched-banner warn",
        text: "请打开官方客户端并保持登录。恢复连接后，任务会按「错过的运行」设置补跑一次或跳过。"
      }));
    }
    if (!state.loading && state.tasks.some((task) => task.enabled === true) && state.autoAttach && state.autoAttach.available !== false && !state.autoAttach.enabled) {
      banners.push(el(doc, "div", { class: "sched-banner warn", "data-ekd-autoattach-banner": "true" }, [
        el(doc, "div", { class: "sched-banner-row" }, [
          el(doc, "span", {
            text: "尚未开启「随 Kimi Code 自动接入」。Kimi Code 重启后，定时任务需要等您手动接入才会继续运行。"
          }),
          typeof ctx.ui?.openSettings === "function" ? el(doc, "button", {
            type: "button",
            class: "sched-btn",
            text: "前往设置开启",
            onClick: async () => {
              try {
                await ctx.ui.openSettings("");
              } catch (error) {
                state.error = error instanceof Error ? error.message : String(error);
                notify();
              }
            }
          }) : null
        ])
      ]));
    }
    banners.push(el(doc, "div", { class: "sched-info-strip", "data-ekd-sleep-note": "true" }, [
      el(doc, "span", {
        text: "运行期间是否防止休眠，取决于官方设置里的「防止休眠」；系统通知遵循官方「通用 → 系统通知」开关（仅补发运行失败、校验失败与被跳过）。"
      }),
      typeof ctx.ui?.openSettings === "function" ? el(doc, "button", {
        type: "button",
        class: "sched-link-btn",
        text: "打开官方设置 →",
        onClick: async () => {
          try {
            await ctx.ui.openSettings("general");
          } catch (error) {
            state.error = error instanceof Error ? error.message : String(error);
            notify();
          }
        }
      }) : null
    ]));
    if (state.error) {
      banners.push(el(doc, "div", { class: "sched-banner error", role: "alert", text: state.error }));
    }
    const bodyChildren = [];
    const taskIds = new Set(state.tasks.map((task) => task.id));
    for (const id of taskCards.keys()) if (!taskIds.has(id)) taskCards.delete(id);
    if (state.loading) {
      bodyChildren.push(el(doc, "div", { class: "sched-banner", text: "正在加载定时任务与运行记录…" }));
    } else if (state.activeTab === "tasks") {
      guardrails.update();
      bodyChildren.push(guardrails.node);
      if (state.tasks.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "还没有定时任务" }),
          el(doc, "p", { text: "创建一个每天或按周期自动执行的任务，也可以先从只读分析模板开始，并先「立即试运行」一次。" }),
          el(doc, "div", { class: "sched-tpl-row" }, READONLY_TEMPLATES.map(
            (tpl) => el(doc, "button", {
              type: "button",
              class: "sched-btn",
              text: tpl.label,
              onClick: () => openTaskDialog({ name: tpl.name, prompt: tpl.prompt, permissionMode: "manual" })
            })
          )),
          el(doc, "button", { type: "button", class: "sched-btn primary", text: "+ 新建定时任务", onClick: () => openTaskDialog() })
        ]));
      } else {
        bodyChildren.push(...renderTaskList(taskCards, state.tasks, (task) => card(doc, task, {})));
      }
    } else {
      const filterSel = el(doc, "select", {
        class: "sched-select",
        "aria-label": "按任务筛选",
        onChange: (e) => {
          state.runFilterTaskId = e.target.value;
          void refreshAll();
        }
      }, [
        el(doc, "option", { value: "", text: "全部任务" }),
        ...state.tasks.map((t) => el(doc, "option", { value: t.id, text: t.name }))
      ]);
      filterSel.value = state.runFilterTaskId;
      const toolbar = el(doc, "div", { class: "sched-toolbar" }, [
        filterSel,
        el(doc, "label", { class: "sched-check" }, [
          el(doc, "input", {
            type: "checkbox",
            role: "switch",
            class: "ekdp-p-switch",
            checked: Boolean(state.prefs?.autoMarkRead),
            onChange: async (e) => {
              try {
                await ctx.core.request("schedule.prefs", { autoMarkRead: e.target.checked });
                await refreshAll();
              } catch (error) {
                state.error = error instanceof Error ? error.message : String(error);
                notify();
              }
            }
          }),
          "完成后自动标为已读"
        ]),
        el(doc, "button", {
          type: "button",
          class: "sched-btn",
          disabled: state.unreadCount === 0,
          text: "全部标为已读",
          onClick: async () => {
            try {
              const res = await ctx.core.request("schedule.markAllRead", {});
              await refreshAll();
              if (res?.archiveError) {
                state.error = res.archiveError;
                notify();
              }
            } catch (error) {
              state.error = error instanceof Error ? error.message : String(error);
              notify();
            }
          }
        })
      ]);
      bodyChildren.push(toolbar);
      if (state.runs.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "暂无运行记录" }),
          el(doc, "p", { text: "任务到点执行或点击「立即运行一次」后，运行结果会按时间倒序出现在这里。" })
        ]));
      } else {
        for (const run of state.runs) {
          bodyChildren.push(renderRunCard(doc, run, { ctx, state, refreshAll, notify, closeMainArea }));
        }
      }
    }
    heading.replaceChildren(head, tabs);
    bannersSlot.replaceChildren(...banners);
    syncChildren(body, bodyChildren);
  };
  listeners.add(draw);
  draw();
  void refreshSessions();
  void refreshAll();
  return () => {
    listeners.delete(draw);
    dispose();
  };
}

// plugins/scheduler-src/src/ui/right-panel.js
function renderSessionRightPanel(element, { ctx, state, listeners, card, refreshSessions, refreshAll, openTaskDialog, openMainArea }) {
  const doc = element.ownerDocument;
  const { shell, dispose } = mountShell(ctx, element, true);
  const heading = el(doc, "div", {});
  const bannersSlot = el(doc, "div", {});
  const body = el(doc, "div", { class: "sched-body" });
  shell.replaceChildren(heading, bannersSlot, body);
  const cards = /* @__PURE__ */ new Map();
  const draw = () => {
    const activeId = ctx.sessions?.activeId?.() || state.rightPanelSessionId || "";
    state.rightPanelSessionId = activeId;
    const activeSession = state.sessions.find((s) => s.id === activeId);
    const boundTasks = activeId ? state.tasks.filter((t) => t.mode === "bound_session" && t.sessionId === activeId) : [];
    const head = el(doc, "div", { class: "sched-head" }, [
      el(doc, "div", { class: "sched-head-main" }, [
        el(doc, "h2", { class: "sched-title", text: "本会话定时任务" }),
        el(doc, "p", { class: "sched-subtitle", text: "查看并管理绑定当前会话的定时任务" })
      ]),
      el(doc, "div", { class: "sched-head-actions" }, [
        el(doc, "button", {
          type: "button",
          class: "sched-btn",
          text: "全部任务",
          onClick: () => openMainArea("tasks")
        }),
        el(doc, "button", {
          type: "button",
          class: "sched-btn primary",
          disabled: !activeId,
          text: "+ 为本会话创建定时任务",
          onClick: () => openTaskDialog({
            mode: "bound_session",
            sessionId: activeId,
            cwd: activeSession?.cwd || ""
          })
        })
      ])
    ]);
    const bodyChildren = [];
    const taskIds = new Set(boundTasks.map((task) => task.id));
    for (const id of cards.keys()) if (!taskIds.has(id)) cards.delete(id);
    if (!activeId) {
      bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
        el(doc, "strong", { text: "当前没有活动会话" }),
        el(doc, "p", { text: "打开任意会话后再从会话信息进入，即可查看并创建绑定该会话的定时任务。" })
      ]));
    } else {
      bodyChildren.push(el(doc, "div", {
        class: "sched-banner",
        text: `当前会话：${activeSession?.title || activeId}${activeSession?.cwd ? `（${activeSession.cwd}）` : ""}`
      }));
      if (state.loading) {
        bodyChildren.push(el(doc, "div", { class: "sched-banner", text: "加载中…" }));
      } else if (boundTasks.length === 0) {
        bodyChildren.push(el(doc, "div", { class: "sched-empty" }, [
          el(doc, "strong", { text: "本会话还没有绑定定时任务" }),
          el(doc, "p", { text: "创建后，任务会按调度自动向本会话投递提示词；若会话正忙，最多等待 10 分钟。" }),
          el(doc, "button", {
            type: "button",
            class: "sched-btn primary",
            text: "为本会话创建定时任务",
            onClick: () => openTaskDialog({
              mode: "bound_session",
              sessionId: activeId,
              cwd: activeSession?.cwd || ""
            })
          })
        ]));
      } else {
        bodyChildren.push(...renderTaskList(cards, boundTasks, (task) => card(doc, task, { compact: true })));
      }
    }
    const banners = [];
    if (state.error) {
      banners.push(el(doc, "div", { class: "sched-banner error", role: "alert", "data-ekd-right-error": "true", text: state.error }));
    }
    heading.replaceChildren(head);
    bannersSlot.replaceChildren(...banners);
    syncChildren(body, bodyChildren);
  };
  listeners.add(draw);
  draw();
  void refreshSessions();
  void refreshAll();
  return () => {
    listeners.delete(draw);
    dispose();
  };
}

// plugins/scheduler-src/src/state/task-actions.js
function createTaskActions(notify) {
  const table = /* @__PURE__ */ new Map();
  return (taskId) => {
    if (!table.has(taskId)) {
      let cardBusy = false;
      const state = {
        get busy() {
          return cardBusy;
        },
        running: false,
        confirmingDelete: false,
        runWarning: null,
        async perform(action, { run = false } = {}) {
          if (cardBusy) return;
          cardBusy = true;
          state.running = run;
          notify();
          try {
            await action();
          } finally {
            cardBusy = false;
            state.running = false;
            notify();
          }
        }
      };
      table.set(taskId, state);
    }
    return table.get(taskId);
  };
}

// plugins/scheduler-src/src/ui/task-card.js
function createTaskCard(doc, initialTask, options, { ctx, state, actionFor, notify, refreshAll, openTaskDialog, isDisposed, service }) {
  let task = initialTask;
  const action = actionFor(task.id);
  const title = el(doc, "span", { class: "sched-card-title" });
  const mode = el(doc, "span", { class: "sched-pill" });
  const yolo = el(doc, "span", { class: "sched-pill warn" });
  const status = el(doc, "span", { class: "sched-pill" });
  const meta = el(doc, "div", { class: "sched-meta" });
  let metaKey;
  const onError = (error) => {
    state.error = error instanceof Error ? error.message : String(error);
    notify();
  };
  const perform = (fn, config) => void action.perform(async () => {
    try {
      await fn();
    } catch (error) {
      onError(error);
    }
  }, config);
  const toggle = el(doc, "button", { type: "button", class: "sched-switch", onClick: () => perform(async () => {
    await ctx.core.request("schedule.toggle", { id: task.id, enabled: !task.enabled });
    await refreshAll();
  }) });
  const taskRevision = (value) => JSON.stringify([value.id, value.mode, value.sessionId, value.cwd, value.permissionMode, Boolean(value.allowDirtyYolo), value.revision, value.updatedAt]);
  async function runNow() {
    const current = task;
    const revision = taskRevision(current);
    const stillCurrent = () => !isDisposed() && state.tasks.some((candidate) => candidate.id === current.id && taskRevision(candidate) === revision);
    action.runWarning = null;
    if (requiresWorkspaceProtection(current.permissionMode) && !current.allowDirtyYolo) {
      const sessions = current.mode === "bound_session" ? await service.sessions() : [];
      const cwd = String(sessions.find((session) => session.id === current.sessionId)?.cwd || current.cwd || "").trim();
      if (!stillCurrent()) return;
      const result = await checkWorkspace((...args) => ctx.core.request(...args), cwd);
      if (!stillCurrent()) return;
      if (requiresWorkspaceConfirmation(result)) {
        action.runWarning = { revision, cwd, result };
        return;
      }
    }
    if (isDisposed() || !state.kapConnected || state.runningTaskIds.includes(current.id)) return;
    await ctx.core.request("schedule.runNow", { id: current.id });
    if (!options.compact) state.activeTab = "runs";
    await refreshAll();
  }
  const runButton = el(doc, "button", {
    type: "button",
    class: "sched-btn",
    text: "立即运行一次",
    onClick: () => perform(() => runNow(), { run: true })
  });
  const edit = el(doc, "button", { type: "button", class: "sched-btn", text: "编辑", onClick: () => openTaskDialog(task) });
  const remove = el(doc, "button", { type: "button", class: "sched-btn danger", text: "删除", onClick: () => {
    if (action.busy) return;
    action.confirmingDelete = true;
    action.runWarning = null;
    notify();
  } });
  const confirmDelete = el(doc, "button", { type: "button", class: "sched-btn danger", text: "确认删除", onClick: () => {
    if (action.confirmingDelete) perform(async () => {
      await ctx.core.request("schedule.delete", { id: task.id });
      action.confirmingDelete = false;
      await refreshAll();
    });
  } });
  const cancel = el(doc, "button", { type: "button", class: "sched-btn quiet", text: "取消", onClick: () => {
    action.confirmingDelete = false;
    action.runWarning = null;
    notify();
  } });
  const editRisk = el(doc, "button", { type: "button", class: "sched-btn danger", "data-ekd-edit-risk": "true", text: "去编辑确认风险", onClick: () => {
    action.runWarning = null;
    notify();
    openTaskDialog(task, { focusYoloRisk: true });
  } });
  const deleteHint = el(doc, "span", { class: "sched-delete-hint", "data-ekd-delete-hint": "true" });
  const runHint = el(doc, "span", { class: "sched-delete-hint", "data-ekd-run-hint": "true", role: "status" });
  const node = el(doc, "div", { class: "sched-card", "data-ekd-task-id": task.id }, [
    el(doc, "div", { class: "sched-card-top" }, [title, mode, yolo, status, toggle]),
    meta,
    deleteHint,
    runHint,
    el(doc, "div", { class: "sched-actions" }, [runButton, edit, remove, confirmDelete, editRisk, cancel])
  ]);
  const row = (label, value) => el(doc, "div", {}, [el(doc, "strong", { text: label }), value]);
  function update(next) {
    task = next;
    const running = state.runningTaskIds.includes(task.id);
    const warning = action.runWarning?.revision === taskRevision(task) ? action.runWarning : null;
    if (!warning) action.runWarning = null;
    title.textContent = task.name;
    mode.textContent = task.mode === "bound_session" ? "绑定会话" : "新开会话";
    const showPermBadge = requiresWorkspaceProtection(task.permissionMode);
    yolo.hidden = !showPermBadge;
    yolo.textContent = showPermBadge ? permissionModeBadgeText(task.permissionMode, task.allowDirtyYolo) : "";
    status.className = `sched-pill${running ? " accent" : task.enabled ? " ok" : ""}`;
    status.textContent = running ? "运行中" : task.enabled ? "已启用" : "已暂停";
    toggle.textContent = task.enabled ? "启用中" : "已暂停";
    toggle.setAttribute("aria-pressed", String(Boolean(task.enabled)));
    toggle.disabled = action.busy;
    runButton.disabled = action.busy || running || !state.kapConnected;
    runButton.textContent = action.running ? "试运行中…" : "立即运行一次";
    runButton.title = state.kapConnected ? "" : "KAP 未连接时无法执行任务。";
    edit.disabled = action.busy;
    remove.hidden = action.confirmingDelete;
    remove.disabled = action.busy;
    confirmDelete.hidden = !action.confirmingDelete;
    confirmDelete.disabled = action.busy;
    editRisk.hidden = !warning;
    editRisk.disabled = action.busy;
    cancel.hidden = !action.confirmingDelete && !warning;
    cancel.disabled = action.busy;
    deleteHint.hidden = !action.confirmingDelete;
    deleteHint.textContent = `删除「${task.name}」后其运行记录也会一并移除，且无法恢复。`;
    const permLabel = permissionModeBadgeText(task.permissionMode, false);
    runHint.hidden = !warning;
    runHint.textContent = warning ? warning.result.kind === "unknown" ? `未知工作区状态（${warning.result.error}），且当前「${permLabel}」任务未开启「允许脏工作区」。请核对目录或前往编辑任务确认风险并保存后再运行。` : `目录存在未提交改动，且当前「${permLabel}」任务未开启「允许脏工作区」，核心会拒绝直接运行。请先清理改动，或前往编辑任务勾选风险确认并保存后再运行。` : "";
    const rows = [
      ["调度：", task.scheduleSummary || "—"],
      ["下次运行：", task.enabled ? task.nextRunAt ? formatDateTime(task.nextRunAt) : "无后续计划" : "已暂停"]
    ];
    if (task.mode === "bound_session") {
      rows.push(["绑定会话：", task.sessionTitle || task.sessionId], ["缓存保活参考：", keepAliveStatusText(task)]);
    } else if (task.cwd) rows.push(["目录：", task.cwd]);
    const archive = task.mode === "new_session" ? task.archiveOnRead ? " · 已读自动归档" : " · 已读不归档" : "";
    rows.push(["护栏与归档：", `超时 ${task.timeoutMinutes || 30} 分钟 · ${task.maxTurns > 0 ? `最多 ${task.maxTurns} 回合` : "回合不限"}${archive}`]);
    if (task.lastStatus) {
      rows.push(["上次结果：", `${RUN_STATUS_LABELS[task.lastStatus] || task.lastStatus}${task.lastRunAt ? `（${formatDateTime(task.lastRunAt)}）` : ""}${task.lastSummary ? ` · ${task.lastSummary}` : ""}`]);
    }
    const nextKey = JSON.stringify(rows);
    if (nextKey !== metaKey) {
      metaKey = nextKey;
      meta.replaceChildren(...rows.map(([label, value]) => row(label, value)));
    }
  }
  return { node, update };
}

// plugins/scheduler-src/src/services/schedule.js
function createScheduleService(ctx) {
  const lowFrequency = (load) => {
    let current;
    let freshUntil = 0;
    return () => {
      if (!current || Date.now() >= freshUntil) {
        freshUntil = Date.now() + 3e4;
        current = Promise.resolve().then(load).catch(() => {
          freshUntil = 0;
          return [];
        });
      }
      return current;
    };
  };
  const sessionsCache = lowFrequency(async () => {
    const result = await ctx.core.request("sessions.list", {});
    return Array.isArray(result?.items) ? result.items : [];
  });
  const modelsCache = lowFrequency(async () => {
    const result = await ctx.models?.list?.();
    return Array.isArray(result) ? result : [];
  });
  return {
    read(taskId, signal) {
      const options = { signal };
      return Promise.all([
        ctx.core.request("schedule.list", {}, options),
        ctx.core.request("schedule.runs", { taskId, limit: 80 }, options)
      ]);
    },
    sessions: sessionsCache,
    models: modelsCache
  };
}

// plugins/scheduler-src/src/state/refresh.js
var EVENT_DELAY_MS = 40;
var REQUEST_TIMEOUT_MS = 1e4;
function createScheduleRefresh({ service, state, canRefresh, notify }) {
  let active = null;
  let scheduled = null;
  let pending = false;
  let controller;
  let disposed = false;
  async function read() {
    const filter = state.runFilterTaskId;
    const request = new AbortController();
    controller = request;
    let timeout;
    try {
      const [tasks, runs] = await Promise.race([
        service.read(filter, request.signal),
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error("读取定时任务和运行记录超时，请刷新重试。"));
            request.abort();
          }, REQUEST_TIMEOUT_MS);
        })
      ]);
      if (disposed) return;
      state.error = "";
      state.tasks = Array.isArray(tasks?.items) ? tasks.items : [];
      state.kapConnected = Boolean(tasks?.kapConnected);
      state.kapReason = tasks?.kapReason || "";
      state.runningTaskIds = Array.isArray(tasks?.runningTaskIds) ? tasks.runningTaskIds : [];
      state.unreadCount = Number(tasks?.unreadCount || 0);
      const prefs = tasks?.prefs || {};
      state.prefs = {
        autoMarkRead: Boolean(prefs.autoMarkRead),
        maxConcurrent: typeof prefs.maxConcurrent === "number" && prefs.maxConcurrent >= 1 ? prefs.maxConcurrent : 2,
        minQuotaPercent: typeof prefs.minQuotaPercent === "number" && prefs.minQuotaPercent >= 0 ? prefs.minQuotaPercent : 10
      };
      state.autoAttach = tasks?.autoAttach && typeof tasks.autoAttach === "object" ? tasks.autoAttach : null;
      if (filter === state.runFilterTaskId) state.runs = Array.isArray(runs?.items) ? runs.items : [];
      else pending = true;
    } catch (error) {
      if (disposed) return;
      state.error = error instanceof Error ? error.message : String(error);
    } finally {
      clearTimeout(timeout);
      if (!disposed) {
        state.loading = false;
        notify();
      }
    }
  }
  function refresh() {
    if (disposed || !canRefresh()) return Promise.resolve();
    clearTimeout(scheduled);
    scheduled = null;
    pending = true;
    if (!active) {
      active = Promise.resolve().then(async () => {
        while (pending && !disposed && canRefresh()) {
          pending = false;
          await read();
        }
      }).finally(() => {
        active = null;
      });
    }
    return active;
  }
  function schedule() {
    if (disposed || !canRefresh() || scheduled !== null) return;
    scheduled = setTimeout(() => void refresh(), EVENT_DELAY_MS);
  }
  function dispose() {
    disposed = true;
    pending = false;
    clearTimeout(scheduled);
    controller?.abort();
  }
  return { refresh, schedule, dispose };
}

// plugins/scheduler-src/src/state/store.js
export async function activate(ctx) {
  let disposed = false;
  let mainHandle = null;
  let panelHandle = null;
  const state = {
    loading: true,
    error: "",
    activeTab: "tasks",
    tasks: [],
    runs: [],
    runFilterTaskId: "",
    kapConnected: true,
    kapReason: "",
    runningTaskIds: [],
    unreadCount: 0,
    prefs: { autoMarkRead: false, maxConcurrent: 2, minQuotaPercent: 10 },
    autoAttach: null,
    highlightRunId: "",
    prefsNotice: "",
    models: [],
    loadingModels: false,
    sessions: [],
    rightPanelSessionId: ""
  };
  const listeners = /* @__PURE__ */ new Set();
  const actionFor = createTaskActions(notify);
  const card = (doc, task, options) => createTaskCard(doc, task, options, { ctx, state, actionFor, notify, refreshAll, openTaskDialog, isDisposed: () => disposed, service });
  function notify() {
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
      }
    }
  }
  const service = createScheduleService(ctx);
  const refreshState = createScheduleRefresh({ service, state, notify, canRefresh: () => listeners.size > 0 });
  const refreshAll = refreshState.refresh;
  let scheduleSubscription;
  try {
    scheduleSubscription = ctx.events?.on?.("schedule", refreshState.schedule);
  } catch {
  }
  const fallbackPoll = scheduleSubscription ? null : setInterval(() => {
    if (typeof document === "undefined" || document.visibilityState !== "hidden") refreshState.schedule();
  }, 3e4);
  fallbackPoll?.unref?.();
  function refreshSessions() {
    return service.sessions().then((sessions) => {
      if (!disposed && state.sessions !== sessions) {
        state.sessions = sessions;
        notify();
      }
    });
  }
  function refreshModels() {
    state.loadingModels = true;
    return service.models().then((models) => {
      if (!disposed) {
        state.models = models;
        state.loadingModels = false;
      }
    }).catch(() => {
      if (!disposed) state.loadingModels = false;
    });
  }
  function closeMainArea() {
    if (!mainHandle) return;
    const handle = mainHandle;
    mainHandle = null;
    handle.dispose();
  }
  const onActiveSessionChange = () => {
    closeMainArea();
    state.rightPanelSessionId = ctx.sessions?.activeId?.() || "";
    if (listeners.size > 0) void refreshSessions();
    notify();
  };
  const onOpenRunsEvent = (event) => {
    const detail = event && typeof event === "object" ? event.detail : null;
    if (detail && typeof detail === "object") {
      state.runFilterTaskId = typeof detail.taskId === "string" ? detail.taskId : "";
      state.highlightRunId = typeof detail.runId === "string" ? detail.runId : "";
    }
    openMainArea("runs");
  };
  const onAttachChanged = () => {
    void refreshAll();
  };
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("ekd:active-session", onActiveSessionChange);
    window.addEventListener("ekd:scheduler-open-runs", onOpenRunsEvent);
    window.addEventListener("ekd:attach-changed", onAttachChanged);
  }
  const taskDialog = createTaskDialog({ ctx, state, isDisposed: () => disposed, refreshSessions, refreshModels, refreshAll });
  const openTaskDialog = taskDialog.open;
  const view = { ctx, state, notify, listeners, card, refreshSessions, refreshAll, closeMainArea, openTaskDialog, openMainArea };
  function openMainArea(initialTab) {
    if (disposed) return;
    if (initialTab) state.activeTab = initialTab;
    if (!ctx.mainArea) return;
    if (mainHandle && !state.mainHostEl?.isConnected) {
      mainHandle = null;
    }
    if (!mainHandle) {
      mainHandle = ctx.mainArea.mount({
        mode: "page",
        render: (element) => {
          const cleanup = renderMainArea(element, view);
          state.mainHostEl = element;
          return () => {
            if (state.mainHostEl === element) {
              state.mainHostEl = null;
              mainHandle = null;
            }
            cleanup();
          };
        }
      });
    } else {
      notify();
      void refreshAll();
    }
  }
  if (ctx.sidebarNav) {
    ctx.sidebarNav.add({
      id: "scheduler",
      title: "定时任务",
      icon: SCHEDULER_ICON,
      open: () => openMainArea()
    });
  }
  if (ctx.rightPanel) {
    panelHandle = ctx.rightPanel.mount({
      title: "定时任务",
      render: (element) => renderSessionRightPanel(element, view)
    });
  }
  if (ctx.entry) {
    ctx.entry.add({
      id: "scheduler-session",
      title: "定时任务",
      icon: SCHEDULER_ICON,
      open: () => {
        state.rightPanelSessionId = ctx.sessions?.activeId?.() || "";
        if (panelHandle) {
          const mounted = listeners.size;
          panelHandle.open();
          if (mounted && listeners.size === mounted) void refreshAll();
        } else {
          openMainArea("tasks");
        }
      }
    });
  }
  ctx.onDispose?.(() => {
    disposed = true;
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("ekd:active-session", onActiveSessionChange);
      window.removeEventListener("ekd:scheduler-open-runs", onOpenRunsEvent);
      window.removeEventListener("ekd:attach-changed", onAttachChanged);
    }
    scheduleSubscription?.dispose?.();
    if (typeof scheduleSubscription === "function") scheduleSubscription();
    clearInterval(fallbackPoll);
    refreshState.dispose();
    taskDialog.dispose();
    closeMainArea();
    panelHandle?.dispose();
    panelHandle = null;
    listeners.clear();
  });
  return { status: "active" };
}
export {
  FAILURE_KIND_LABELS,
  PERMISSION_MODES,
  PLUGIN_ID,
  PROMPT_VARIABLES,
  READONLY_TEMPLATES,
  RUN_STATUS_LABELS,
  SCHEDULER_ICON,
  TRIGGER_LABELS,
  buildScheduleRule,
  defaultDraft,
  effortOptionsForModel,
  estimateNextRun,
  formatModelOptionLabel,
  formatSchedulePreview,
  hasPromptVariables,
  keepAliveStatusText,
  normalizeClock,
  parseTimesList,
  previewPromptTemplate,
  resolveDefaultCwd,
  switchScheduleKind
};
