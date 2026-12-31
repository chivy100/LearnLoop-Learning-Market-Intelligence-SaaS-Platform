import express from 'express';
import { z } from 'zod';
import { requireJsonContentType, sendSuccess } from '../../../http/error-handler.js';
import { parseStrictDto } from '../auth.schemas.js';

const password = z.string().min(1).max(512);
const appCode = z.string().transform((value) => value.replace(/\s/gu, '')).pipe(z.string().regex(/^\d{6}$/u, 'Enter the 6 digits'));
const anyCode = z.string().trim().min(6).max(20);

export const mfaLoginBodySchema = z.strictObject({ challengeToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/u), code: anyCode });
const setupBody = z.strictObject({ password });
const confirmBody = z.strictObject({ code: appCode });
const disableBody = z.strictObject({ password, code: anyCode });

/** `/api/v1/me/mfa`: the signed-in person's own second step. */
export function createMfaRouter({ mfaService, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  if (!mfaService || typeof authenticateMiddleware !== 'function' || !rateLimiters?.mfaUser) throw new Error('createMfaRouter requires its service, authentication and limiter');
  const router = express.Router();
  const send = (action) => async (req, res) => sendSuccess(res, { statusCode: 200, data: await action(req), requestId: req.requestId, now });
  const write = [authenticateMiddleware, rateLimiters.mfaUser, requireJsonContentType];
  const input = (schema, req) => ({ authContext: req.auth, requestId: req.requestId, ...parseStrictDto(schema, req.body) });
  router.get('/', authenticateMiddleware, send((req) => mfaService.status({ authContext: req.auth })));
  router.post('/setup', ...write, send((req) => mfaService.startSetup(input(setupBody, req))));
  router.post('/confirm', ...write, send((req) => mfaService.confirmSetup(input(confirmBody, req))));
  router.post('/disable', ...write, send((req) => mfaService.disable(input(disableBody, req))));
  router.post('/recovery-codes', ...write, send((req) => mfaService.renewRecoveryCodes(input(setupBody, req))));
  return router;
}
