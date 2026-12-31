const HOUR = 60 * 60 * 1000;

/** Runs named clean-up tasks a minute after start and then every hour. One failing task does not stop the others. */
export function createMaintenanceRunner({ tasks, logger = null, everyMs = HOUR, firstAfterMs = 60_000 }) {
  let timer = null;
  let running = null;
  let stopped = false;

  async function runOnce() {
    const done = {};
    for (const [name, task] of Object.entries(tasks)) {
      if (stopped) break;
      try {
        done[name] = await task();
      } catch (error) {
        logger?.error?.('A maintenance task failed', { incidentCode: 'MAINTENANCE_FAILED', task: name, errorCode: error?.code ?? 'UNKNOWN' });
      }
    }
    return done;
  }

  function schedule(delay) {
    timer = setTimeout(() => {
      running = runOnce().finally(() => {
        running = null;
        if (!stopped) schedule(everyMs);
      });
    }, delay);
    timer.unref();
  }

  return Object.freeze({
    runOnce,
    start() { if (!timer && !stopped) schedule(firstAfterMs); },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
    },
  });
}
