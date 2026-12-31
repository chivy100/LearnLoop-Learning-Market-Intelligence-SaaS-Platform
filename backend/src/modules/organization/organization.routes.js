import express from 'express';
import { DEFAULT_JSON_BODY_LIMIT_BYTES } from '../../config/env.js';
import { jsonParseErrorMapper, requireJsonContentType, sendSuccess } from '../../http/error-handler.js';
import { readSingleFile } from '../files/file.routes.js';
import { FILE_LIMITS } from '../files/file-inspection.js';
import { UUID_PATTERN } from '../trust-governance/org-assignment.schemas.js';
import { notFound } from './organization.schemas.js';

const ids = (...names) => (req, _res, next) => (names.every((name) => UUID_PATTERN.test(String(req.params?.[name]))) ? next() : next(notFound()));

function helpers(jsonBodyLimit, now) {
  return {
    json: [requireJsonContentType, express.json({ limit: jsonBodyLimit, strict: true }), jsonParseErrorMapper],
    send: (req, res, data, extra = {}) => sendSuccess(res, { data, requestId: req.requestId, now, ...extra }),
  };
}

/** `/api/v1/orgs/:orgId/...`: invitations, the organization's page, its settings and what it uses. */
export function createOrganizationRouter({ invitationService, settingsService, authenticateMiddleware, rateLimiters, jsonBodyLimit = DEFAULT_JSON_BODY_LIMIT_BYTES, now = () => new Date() } = {}) {
  if (!invitationService || !settingsService || !authenticateMiddleware || !rateLimiters?.invitationSendUser || !rateLimiters?.fileUploadUser) throw new Error('createOrganizationRouter requires its services, authentication and limiters');
  const router = express.Router();
  const { json, send } = helpers(jsonBodyLimit, now);
  const scope = (req) => ({ authContext: req.auth, organizationPublicId: req.params.orgId, requestId: req.requestId });
  const org = [authenticateMiddleware, ids('orgId')];
  const one = [authenticateMiddleware, ids('orgId', 'invitationId')];

  router.get('/:orgId/invitations', ...org, async (req, res) => {
    const { items, pagination } = await invitationService.list({ ...scope(req), query: req.query });
    return send(req, res, items, { pagination });
  });
  router.post('/:orgId/invitations', ...org, rateLimiters.invitationSendUser, ...json, async (req, res) => send(req, res, await invitationService.create({ ...scope(req), payload: req.body }), { statusCode: 201 }));
  router.post('/:orgId/invitations/:invitationId/resend', ...one, rateLimiters.invitationSendUser, async (req, res) => send(req, res, await invitationService.resend({ ...scope(req), invitationId: req.params.invitationId })));
  router.post('/:orgId/invitations/:invitationId/revoke', ...one, async (req, res) => send(req, res, await invitationService.revoke({ ...scope(req), invitationId: req.params.invitationId })));

  router.get('/:orgId/profile', ...org, async (req, res) => send(req, res, await settingsService.profile(scope(req))));
  router.get('/:orgId/usage', ...org, async (req, res) => send(req, res, await settingsService.usage(scope(req))));
  router.put('/:orgId/settings', ...org, ...json, async (req, res) => send(req, res, await settingsService.update({ ...scope(req), payload: req.body })));
  router.post('/:orgId/logo', ...org, rateLimiters.fileUploadUser, async (req, res) => {
    const upload = await readSingleFile(req, { maxBytes: FILE_LIMITS.imageBytes });
    return send(req, res, await settingsService.setLogo({ ...scope(req), upload }));
  });
  router.delete('/:orgId/logo', ...org, async (req, res) => send(req, res, await settingsService.setLogo({ ...scope(req), upload: null })));
  router.post('/:orgId/export', ...org, rateLimiters.invitationSendUser, ...json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return send(req, res, await settingsService.export({ ...scope(req), payload: req.body }));
  });
  router.post('/:orgId/close', ...org, rateLimiters.invitationSendUser, ...json, async (req, res) => send(req, res, await settingsService.close({ ...scope(req), payload: req.body })));
  return router;
}

/** `/api/v1/invitations`: the invited person looks at an invitation and answers it. */
export function createInvitationResponseRouter({ invitationService, authenticateMiddleware, rateLimiters, jsonBodyLimit = DEFAULT_JSON_BODY_LIMIT_BYTES, now = () => new Date() } = {}) {
  if (!invitationService || !authenticateMiddleware || !rateLimiters?.invitationAnswerUser) throw new Error('createInvitationResponseRouter requires its service, authentication and limiter');
  const router = express.Router();
  const { json, send } = helpers(jsonBodyLimit, now);
  const guard = [authenticateMiddleware, rateLimiters.invitationAnswerUser, ...json];
  const answer = (accept) => async (req, res) => send(req, res, await invitationService.respond({ authContext: req.auth, payload: req.body, accept, requestId: req.requestId }));

  router.post('/preview', ...guard, async (req, res) => send(req, res, await invitationService.preview({ authContext: req.auth, payload: req.body })));
  router.post('/accept', ...guard, answer(true));
  router.post('/decline', ...guard, answer(false));
  return router;
}

/** `/api/v1/admin/orgs/:orgId/limits`: limits set by hand. */
export function createOrganizationLimitsRouter({ settingsService, authenticateMiddleware, rateLimiters, jsonBodyLimit = DEFAULT_JSON_BODY_LIMIT_BYTES, now = () => new Date() } = {}) {
  if (!settingsService || !authenticateMiddleware || !rateLimiters?.invitationSendUser) throw new Error('createOrganizationLimitsRouter requires its service, authentication and limiter');
  const router = express.Router();
  const { json, send } = helpers(jsonBodyLimit, now);
  const scope = (req) => ({ authContext: req.auth, organizationPublicId: req.params.orgId, requestId: req.requestId });
  const org = [authenticateMiddleware, ids('orgId')];

  router.get('/orgs/:orgId/limits', ...org, async (req, res) => send(req, res, await settingsService.limits(scope(req))));
  router.put('/orgs/:orgId/limits', ...org, rateLimiters.invitationSendUser, ...json, async (req, res) => send(req, res, await settingsService.setLimits({ ...scope(req), payload: req.body })));
  return router;
}
