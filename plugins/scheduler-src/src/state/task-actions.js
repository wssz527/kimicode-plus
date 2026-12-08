export function createTaskActions(notify) {
  const table = new Map();
  return taskId => {
    if (!table.has(taskId)) {
      let cardBusy = false;
      const state = {
        get busy() { return cardBusy; },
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
        },
      };
      table.set(taskId, state);
    }
    return table.get(taskId);
  };
}
