import express from 'express';
import { createContentTypeGuard, sendSuccess } from '../../http/error-handler.js';
import { createDuplicateSubmissionGuard } from '../../http/middleware/duplicate-guard.js';
import { validate } from '../../http/middleware/validate.js';
import { readSingleFile } from '../files/file.routes.js';
import { learningRequests as requests } from './learning.schemas.js';

const json = createContentTypeGuard({ allowedTypes: ['application/json'] });
const body = (schema) => [json, validate({ body: schema })];

/** Learning materials of one organization. Mounted under /api/v1/orgs. */
export function createLearningRouter({ learningService, fileService, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  const { assessmentReadUser: read, assessmentWriteUser: write, assessmentAnswerUser: answer, fileUploadUser: upload } = rateLimiters ?? {};
  if (![read, write, answer, upload, authenticateMiddleware].every((middleware) => typeof middleware === 'function')) throw new Error('Learning routes require authentication and their limiters');
  const router = express.Router();
  const base = '/:orgId/learning';
  const once = createDuplicateSubmissionGuard();
  const call = (method, statusCode = 200) => async (req, res) => {
    const { orgId: organizationId, ...params } = req.params;
    const result = await learningService[method]({ authContext: { ...req.auth, requestId: req.requestId }, organizationId, ...params, input: req.body, query: req.query });
    return sendSuccess(res, { statusCode, ...(result?.pagination ? { data: result.items, pagination: result.pagination } : { data: result }), requestId: req.requestId, now });
  };
  router.use(base, authenticateMiddleware);
  router.get(`${base}/modules`, read, call('list'));
  router.post(`${base}/modules`, write, body(requests.create), once, call('create', 201));
  router.get(`${base}/modules/:moduleId`, read, call('get'));
  router.put(`${base}/modules/:moduleId`, write, body(requests.save), call('save'));
  router.patch(`${base}/modules/:moduleId/status`, write, body(requests.status), call('setStatus'));
  router.put(`${base}/modules/:moduleId/audiences/:audience`, write, call('share'));
  router.delete(`${base}/modules/:moduleId/audiences/:audience`, write, call('unshare'));
  router.get(`${base}/modules/:moduleId/audiences/:audience/progress`, read, call('progress'));
  router.get(`${base}/mine`, read, call('listMine'));
  router.get(`${base}/mine/:moduleId`, read, call('getMine'));
  router.put(`${base}/mine/:moduleId/items/:itemId`, answer, body(requests.done), call('mark'));
  router.post(`${base}/files`, upload, async (req, res) => {
    const { organizationId } = await learningService.checkUpload({ authContext: req.auth, organizationId: req.params.orgId });
    const data = await fileService.upload({ authContext: req.auth, purpose: 'learning_file', organizationId, ...await readSingleFile(req) });
    return sendSuccess(res, { statusCode: 201, data, requestId: req.requestId, now });
  });
  return router;
}
