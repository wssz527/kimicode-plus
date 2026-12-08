import { buildScheduleRule } from './schedule-rule.js';

const MINUTE_MS = 60_000;

function wallClock(year, month, day, hour = 0, minute = 0) {
  const value = new Date(0);
  value.setUTCFullYear(year, month, day);
  value.setUTCHours(hour, minute, 0, 0);
  return value;
}

function localInstant(wall) {
  // Match Go time.Date's two zone lookups, including nonexistent/repeated hours.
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

export function nextRun(rule, now) {
  const startDay = parseDate(rule.startDate);
  const lastDay = parseDate(rule.endDate);
  const startAt = startDay ? +localInstant(startDay) : -Infinity;
  const endAt = lastDay ? +withClock(lastDay, "23:59") + MINUTE_MS - 1 : Infinity;
  if (!Number.isFinite(+now) || endAt < startAt || +now >= endAt) return null;
  const bounded = candidate => +candidate > +now && +candidate >= startAt && +candidate <= endAt;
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
    if (!Number.isInteger(rule.intervalValue) || rule.intervalValue < 1 || rule.intervalValue > limit
        || (rule.intervalUnit === "minutes" && !rule.testMode && rule.intervalValue < 5)) return null;
    const step = rule.intervalValue * (rule.intervalUnit === "hours" ? 60 : 1) * MINUTE_MS;
    const time = !startDay ? Math.floor(+now / MINUTE_MS) * MINUTE_MS + step
      : +now < startAt ? startAt : startAt + (Math.floor((+now - startAt) / step) + 1) * step;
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
    const validDays = (rule.daysOfMonth || []).filter(dayOfMonth => Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31);
    if (!validDays.length && !rule.lastDay) return null;
    for (let i = 0; i < 120; i += 1) {
      const last = wallClock(year, month + i + 1, 0).getUTCDate();
      const days = new Set(validDays.filter(dayOfMonth => dayOfMonth <= last));
      if (rule.lastDay) days.add(last);
      for (const dayOfMonth of [...days].sort((a, b) => a - b)) {
        const candidate = withClock(wallClock(year, month + i, dayOfMonth), rule.time);
        if (+candidate > endAt) return null;
        if (bounded(candidate)) return candidate;
      }
    }
    return null;
  }
  const days = rule.kind === "weekdays"
    ? [1, 2, 3, 4, 5]
    : (rule.weekdays || []).filter(dayOfWeek => Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek <= 6);
  if (rule.kind === "weekly" && !days.length) return null;
  const times = rule.kind === "times" ? [...(rule.times || [])].sort() : [rule.time];
  if (!times.length || times.some(time => !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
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

export function estimateNextRun(draft = {}, now = new Date()) {
  if (draft.scheduleKind === "times" && !Array.isArray(draft.times)) return null;
  if (draft.scheduleKind === "monthly" && !Array.isArray(draft.daysOfMonth)) return null;
  const rule = buildScheduleRule(draft);
  if (draft.scheduleKind === "monthly") rule.daysOfMonth = draft.daysOfMonth;
  return nextRun(rule, now);
}
