/**
 * One line per finished (or aborted) request. URL, path, query string, headers, cookies, bodies
 * and user details are never logged because they can carry tokens, IDs or PII; use requestId to
 * correlate a line with a response.
 *
 * With `onlyProblems` (deployed servers) a line is written only for a server error or a slow
 * request, and names the route pattern such as `/:orgId/invitations`, which holds no values.
 */
export const SLOW_REQUEST_MS = 1000;

export function createAccessLogMiddleware({ logger, now = () => process.hrtime.bigint(), onlyProblems = false }) {
  return function accessLog(req, res, next) {
    const startedAt = now();
    const { method } = req;

    res.once('close', () => {
      const durationMs = Number(now() - startedAt) / 1e6;
      const aborted = !res.writableFinished;
      const status = res.statusCode;
      const slow = durationMs >= SLOW_REQUEST_MS;
      if (onlyProblems && status < 500 && !slow) return;
      let level = 'info';
      if (status >= 500) level = 'error';
      else if (status >= 400 || aborted || (onlyProblems && slow)) level = 'warn';

      try {
        logger[level](`${method} ${status} ${durationMs.toFixed(1)}ms`, {
          requestId: req.requestId,
          ...(onlyProblems && req.route?.path ? { route: String(req.route.path) } : {}),
          ...(aborted ? { aborted: true } : {}),
        });
      } catch {
        // Logging must never affect the request.
      }
    });
    next();
  };
}
