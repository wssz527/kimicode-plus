const EXPIRING_SOON_MS = 5 * 60 * 1000;
const SAFETY_POLL_MS = 3000;

function formatRemaining(ms) {
  const totalSec = Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 1000)) : 0;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = n => String(n).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function formatClock(ms) {
  if (!ms || !Number.isFinite(ms)) return "--:--:--";
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export { EXPIRING_SOON_MS, SAFETY_POLL_MS, formatRemaining, formatClock };
