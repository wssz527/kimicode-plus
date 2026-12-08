export function createScheduleService(ctx) {
  const lowFrequency = load => {
    let current;
    let freshUntil = 0;
    return () => {
      if (!current || Date.now() >= freshUntil) {
        freshUntil = Date.now() + 30_000;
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
        ctx.core.request("schedule.runs", { taskId, limit: 80 }, options),
      ]);
    },
    sessions: sessionsCache,
    models: modelsCache,
  };
}
