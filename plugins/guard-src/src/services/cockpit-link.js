export const PLUGIN_ID = "kimicode-plus.guard";
export const COMMAND_OPEN = "kimicode-plus.guard.open";
export const COMMAND_SCAN_NOW = "kimicode-plus.guard.scanNow";
export const COMMAND_COCKPIT_ALERTS = "kimicode-plus.cockpit.receiveGuardAlerts";
export const COMMAND_GUARD_SNAPSHOT = "kimicode-plus.guard.alertSnapshot";
export function reconcileGuardAcknowledgements(linkedIds, alerts, response) {
  const pendingIds = new Set(alerts.map(alert => alert.id));
  const received = Array.isArray(response?.received)
    ? new Set(response.received.filter(id => typeof id === "string" && pendingIds.has(id)))
    : new Set();
  for (const id of [...linkedIds]) {
    if (!pendingIds.has(id) || !received.has(id)) linkedIds.delete(id);
  }
  for (const id of received) linkedIds.add(id);
  return [...received];
}

export const COCKPIT_LINK_RETRY_DELAYS = [1000, 2000, 4000];

export function createCockpitLink(commands, linkedIds, onChanged) {
  let generation = 0;
  let key = "";
  let retryTimer;
  let lastAttempt = 0;
  let stopped = false;
  const deadlines = new Set();
  function invoke(snapshot) {
    let started;
    try { started = commands.invoke(COMMAND_COCKPIT_ALERTS, snapshot); }
    catch (error) { return Promise.reject(error); }
    return Promise.resolve(started);
  }
  function attempt(snapshot, current, index) {
    lastAttempt = Date.now();
    let timer;
    const end = new Promise(resolve => {
      timer = setTimeout(() => resolve(null), 800);
      deadlines.add(timer);
    });
    const probe = typeof commands.list === "function" && snapshot.alerts.length ? (() => {
      return Promise.resolve().then(() => commands.list()).then(list => Array.isArray(list) && list.some(command => command?.name === COMMAND_COCKPIT_ALERTS));
    })() : null;
    const request = probe ? probe.then(available => !stopped && current === generation && available ? invoke(snapshot) : null) : invoke(snapshot);
    void Promise.race([request.catch(() => null), end]).then(result => {
      clearTimeout(timer);
      deadlines.delete(timer);
      if (stopped || current !== generation) return;
      const accepted = reconcileGuardAcknowledgements(linkedIds, snapshot.alerts, result);
      onChanged();
      if (accepted.length < snapshot.alerts.length && index < COCKPIT_LINK_RETRY_DELAYS.length) {
        retryTimer = setTimeout(() => attempt(snapshot, current, index + 1), COCKPIT_LINK_RETRY_DELAYS[index]);
      }
    });
  }
  return {
    sync(snapshot, { reprobe = false, verify = false } = {}) {
      if (stopped || typeof commands?.invoke !== "function") return;
      const signature = JSON.stringify(snapshot.alerts.map(({ at, stalledMs, sinceMs, lastProgressMs, ...alert }) => alert));
      const shouldRecheck = snapshot.alerts.length && Date.now() - lastAttempt >= 10_000 && (reprobe || (verify && linkedIds.size));
      if (signature === key && !shouldRecheck) return;
      if (!key && !snapshot.alerts.length) return;
      key = signature;
      const liveIds = new Set(snapshot.alerts.map(alert => alert.id));
      for (const id of linkedIds) if (!liveIds.has(id)) linkedIds.delete(id);
      clearTimeout(retryTimer);
      attempt(snapshot, ++generation, 0);
    },
    dispose(snapshot) {
      stopped = true;
      generation += 1;
      clearTimeout(retryTimer);
      for (const deadline of deadlines) clearTimeout(deadline);
      deadlines.clear();
      linkedIds.clear();
      if (key && key !== "[]") void invoke({ ...snapshot, alerts: [] }).catch(() => {});
    },
  };
}
