import express from 'express';
import { createContentTypeGuard, sendSuccess } from '../../http/error-handler.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { createDuplicateSubmissionGuard } from '../../http/middleware/duplicate-guard.js';
import { validate } from '../../http/middleware/validate.js';
import { AppError } from '../../shared/errors/app-error.js';
import { readSingleFile } from '../files/file.routes.js';
import { assessmentRequests as requests } from './assessment.schemas.js';

const json = createContentTypeGuard({ allowedTypes: ['application/json'] });
const body = (schema) => [json, validate({ body: schema })];

/** The request id travels with the person, so that every audit entry can be traced to its request. */
const actor = (req) => ({ ...req.auth, requestId: req.requestId });

function createReply(now) {
  /** Lists answer with their items as data and the paging beside it, like every other list. */
  return (work, statusCode = 200) => async (req, res) => {
    const result = await work(req);
    const listed = result?.pagination ? { data: result.items, pagination: result.pagination } : { data: result };
    return sendSuccess(res, { statusCode, ...listed, requestId: req.requestId, now });
  };
}
function requireLimiters(rateLimiters) {
  const { assessmentReadUser, assessmentWriteUser, assessmentAnswerUser, fileUploadUser } = rateLimiters ?? {};
  if (![assessmentReadUser, assessmentWriteUser, assessmentAnswerUser, fileUploadUser].every((limiter) => typeof limiter === 'function')) throw new Error('Assessment routes require their limiters');
  return { read: assessmentReadUser, write: assessmentWriteUser, answer: assessmentAnswerUser, upload: fileUploadUser };
}

/** The same library routes serve an organization and, for LearnLoop's own templates, the platform. */
function addLibraryRoutes(router, base, { library, scopeOf, read, write, reply }) {
  const once = createDuplicateSubmissionGuard();
  const call = (method, pick = () => ({})) => (req) => library[method]({ authContext: actor(req), scope: scopeOf(req), ...pick(req) });
  const query = (req) => ({ query: req.query });
  const input = (req) => ({ input: req.body });
  router.get(`${base}/questions`, read, reply(call('listQuestions', query)));
  router.post(`${base}/questions`, write, body(requests.question), once, reply(call('createQuestion', input), 201));
  router.put(`${base}/questions/:questionId`, write, body(requests.questionChange), reply(call('updateQuestion', (req) => ({ questionId: req.params.questionId, input: req.body }))));
  router.patch(`${base}/questions/:questionId/status`, write, body(requests.status), reply(call('setQuestionStatus', (req) => ({ questionId: req.params.questionId, input: req.body }))));
  router.get(`${base}/rubrics`, read, reply(call('listRubrics', query)));
  router.post(`${base}/rubrics`, write, body(requests.rubric), once, reply(call('createRubric', input), 201));
  router.put(`${base}/rubrics/:rubricId`, write, body(requests.rubricChange), reply(call('updateRubric', (req) => ({ rubricId: req.params.rubricId, input: req.body }))));
  router.patch(`${base}/rubrics/:rubricId/status`, write, body(requests.status), reply(call('setRubricStatus', (req) => ({ rubricId: req.params.rubricId, input: req.body }))));
  router.get(`${base}/library`, read, reply(call('listAssessments', query)));
  router.post(`${base}/library`, write, body(requests.assessment), once, reply(call('createAssessment', input), 201));
  router.get(`${base}/library/:assessmentId`, read, reply(call('getAssessment', (req) => ({ assessmentId: req.params.assessmentId }))));
  const change = (req) => ({ assessmentId: req.params.assessmentId, input: req.body });
  router.put(`${base}/library/:assessmentId/draft`, write, body(requests.draft), reply(call('saveDraft', change)));
  router.post(`${base}/library/:assessmentId/publish`, write, body(requests.revision), reply(call('publish', change)));
  router.post(`${base}/library/:assessmentId/retire`, write, body(requests.revision), reply(call('retire', change)));
  router.post(`${base}/library/:assessmentId/restore`, write, body(requests.revision), reply(call('restore', change)));
  router.post(`${base}/library/:assessmentId/copy`, write, body(requests.empty), once, reply(call('copy', (req) => ({ assessmentId: req.params.assessmentId })), 201));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function createOrgAssessmentRouter({ library, assignments, attempts, fileService, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  const { read, write, answer, upload } = requireLimiters(rateLimiters);
  const router = express.Router();
  const reply = createReply(now);
  const base = '/:orgId/assessments';
  router.use(base, authenticateMiddleware, (req, _res, next) => next(UUID.test(req.params.orgId) ? undefined : new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', message: 'Organization resource not found' })));
  const once = createDuplicateSubmissionGuard();
  const org = (service, method, pick = () => ({})) => (req) => service[method]({ authContext: actor(req), organizationId: req.params.orgId, ...pick(req) });

  addLibraryRoutes(router, base, { library, scopeOf: (req) => ({ organizationId: req.params.orgId }), read, write, reply });
  router.get(`${base}/templates`, read, reply((req) => library.listTemplates({ authContext: actor(req), scope: { organizationId: req.params.orgId }, query: req.query })));

  const assignment = (req) => ({ assignmentId: req.params.assignmentId, input: req.body });
  const attempt = (req) => ({ attemptId: req.params.attemptId, input: req.body });
  router.get(`${base}/assigning-choices`, read, reply(org(assignments, 'choices')));
  router.get(`${base}/cohorts/:cohortId/learners`, read, reply(org(assignments, 'cohortLearners', (req) => ({ cohortId: req.params.cohortId }))));
  router.get(`${base}/assignments`, read, reply(org(assignments, 'list', (req) => ({ query: req.query }))));
  router.post(`${base}/assignments`, write, body(requests.assignment), once, reply(org(assignments, 'create', (req) => ({ input: req.body })), 201));
  router.get(`${base}/assignments/:assignmentId`, read, reply(org(assignments, 'get', assignment)));
  router.patch(`${base}/assignments/:assignmentId`, write, body(requests.assignmentChange), reply(org(assignments, 'change', assignment)));
  router.post(`${base}/assignments/:assignmentId/close`, write, body(requests.empty), reply(org(assignments, 'close', assignment)));

  router.get(`${base}/reviews`, read, reply(org(attempts, 'queue', (req) => ({ query: req.query }))));
  router.get(`${base}/reviews/:attemptId`, read, reply(org(attempts, 'getForReview', attempt)));
  router.put(`${base}/reviews/:attemptId`, write, body(requests.review), reply(org(attempts, 'review', attempt)));

  router.get(`${base}/mine`, read, reply(org(attempts, 'listMine')));
  router.get(`${base}/mine/:assignmentId`, read, reply(org(attempts, 'getMine', assignment)));
  router.post(`${base}/mine/:assignmentId/start`, write, body(requests.empty), reply(org(attempts, 'start', assignment)));
  router.get(`${base}/attempts/:attemptId`, read, reply(org(attempts, 'getAttempt', attempt)));
  router.put(`${base}/attempts/:attemptId/answers/:itemId`, answer, body(requests.answer), reply(org(attempts, 'saveAnswer', (req) => ({ ...attempt(req), itemId: req.params.itemId }))));
  router.post(`${base}/attempts/:attemptId/submit`, write, body(requests.empty), reply(org(attempts, 'submit', attempt)));
  router.post(`${base}/attempts/:attemptId/files`, upload, async (req, res) => {
    const { organizationId } = await attempts.checkUpload({ authContext: actor(req), organizationId: req.params.orgId, attemptId: req.params.attemptId });
    const data = await fileService.upload({ authContext: req.auth, purpose: 'answer_file', organizationId, ...await readSingleFile(req) });
    return sendSuccess(res, { statusCode: 201, data, requestId: req.requestId, now });
  });
  return router;
}

/** Templates and practice quizzes that LearnLoop offers to everyone. Mounted under /api/v1/platform-admin. */
export function createPlatformAssessmentRouter({ library, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  const { read, write } = requireLimiters(rateLimiters);
  const router = express.Router();
  router.use('/assessments', authenticateMiddleware, requireRole('platform_admin'));
  addLibraryRoutes(router, '/assessments', { library, scopeOf: () => ({ platform: true }), read, write, reply: createReply(now) });
  return router;
}
