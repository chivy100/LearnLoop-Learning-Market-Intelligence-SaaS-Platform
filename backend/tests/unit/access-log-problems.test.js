import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createAccessLogMiddleware } from '../../src/http/middleware/access-log.js';

test('[PURE UNIT] a deployed server logs only failures and slow requests, naming the route pattern', () => {
  const lines = [];
  const logger = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (message, meta) => lines.push({ level, message, meta })]));
  const serve = (status, milliseconds) => {
    let calls = 0;
    const log = createAccessLogMiddleware({ logger, onlyProblems: true, now: () => BigInt(calls++ * milliseconds) * 1_000_000n });
    const res = Object.assign(new EventEmitter(), { statusCode: status, writableFinished: true });
    log({ method: 'GET', requestId: 'r1', route: { path: '/:orgId/invitations' } }, res, () => {});
    res.emit('close');
  };
  serve(200, 20);
  serve(404, 20);
  assert.equal(lines.length, 0);
  serve(200, 1500);
  serve(500, 20);
  assert.deepEqual(lines.map((line) => [line.level, line.meta.route]), [['warn', '/:orgId/invitations'], ['error', '/:orgId/invitations']]);
});
