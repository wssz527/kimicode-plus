export function createRefreshQueue(refresh, isPaused) {
  let inFlight;
  let queued;
  function request({ manual = false, forceViews = false, afterCurrent = false } = {}) {
    if (isPaused()) return Promise.resolve();
    if (!inFlight) {
      inFlight = Promise.resolve().then(() => !isPaused() && refresh({ manual, forceViews })).finally(() => {
        inFlight = null;
        if (!queued) return;
        const next = queued;
        queued = null;
        try {
          request(next).then(next.resolve, next.reject);
        } catch (cause) {
          next.reject(cause);
        }
      });
      return inFlight;
    }
    if (!manual && !forceViews && !afterCurrent) return inFlight;
    if (!queued) {
      queued = {};
      queued.promise = new Promise((resolve, reject) => Object.assign(queued, { resolve, reject }));
    }
    queued.manual ||= manual;
    queued.forceViews ||= forceViews;
    return queued.promise;
  }
  return request;
}
