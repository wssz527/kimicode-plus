export function createRefreshQueue(refresh, isDisposed) {
  let inFlight;
  let queued;
  function request({ manual = false, forceViews = false, afterCurrent = false } = {}) {
    if (isDisposed()) return Promise.resolve();
    if (!inFlight) {
      inFlight = Promise.resolve().then(() => refresh({ manual, forceViews })).finally(() => {
        inFlight = null;
        if (!queued) return;
        const next = queued;
        queued = null;
        request(next).then(next.resolve, next.reject);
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
