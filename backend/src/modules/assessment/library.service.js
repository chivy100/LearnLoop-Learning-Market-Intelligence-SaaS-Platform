import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { authorizeOrgMemberInTx } from '../education/education-authz.js';
import { cleanItem, EMPTY_CONTENT, isReviewed, publishProblems, questionProblems, rubricPoints, rubricProblems, totalPoints } from './assessment.rules.js';

export const AUTHOR_ROLES = Object.freeze(['instructor', 'org_admin']);
const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export const refuse = (statusCode, code, message, details = undefined) => { throw new AppError({ statusCode, code, message, details }); };
export const notFound = (message = 'Assessment resource not found') => refuse(404, 'RESOURCE_NOT_FOUND', message);
export const checkedId = (value) => (PUBLIC_ID.test(String(value)) ? value : notFound());
const invalid = (code, message, problems) => refuse(422, code, message, problems.map((problem) => ({ ...problem, message: problem.issue })));
const sameRevision = (row, revision) => { if (Number(row.revision) !== revision) refuse(409, 'STALE_REVISION', 'Someone changed this after you opened it'); };

/**
 * Writing questions, rubrics and assessments. `scope` is { organizationId } for an organization or
 * { platform: true } for the templates LearnLoop offers; the route has already checked the Platform Admin.
 * Everyone who may write in an organization sees its library; only the author or an Org Admin changes a row.
 */
export function createAssessmentLibraryService({ dbGateway, repository, auditWriter }) {
  function run(authContext, scope, isMutation, work) {
    return dbGateway.withTransaction(async (tx) => {
      const { requestId = null } = authContext;
      if (scope.platform) return work(tx, { requestId, organizationId: null, userId: String(authContext.userId), mayEdit: () => true });
      const access = await authorizeOrgMemberInTx({ tx, authContext, organizationId: scope.organizationId, allowedRoles: AUTHOR_ROLES, isMutation, AppError });
      return work(tx, { requestId, organizationId: access.organizationId, userId: access.actorUserId, mayEdit: (row) => access.isOrgAdmin || String(row.createdBy) === access.actorUserId });
    });
  }
  const editable = (actor, row) => {
    if (!row) notFound();
    if (!actor.mayEdit(row)) refuse(403, 'AUTHOR_ONLY', 'Only the author or an organization administrator can change this');
    return row;
  };
  async function checkSkill(tx, code) {
    if (code && !await repository.skillExists(tx, code)) refuse(422, 'VALIDATION_ERROR', 'Unknown skill', [{ field: 'skillCode', issue: 'UNKNOWN_SKILL', message: 'Unknown skill' }]);
    return code ?? null;
  }
  const audit = (tx, actor, actionCode, targetType, targetRef, metadata = null) => auditWriter.record({ tx, requestId: actor.requestId, actorUserId: actor.userId, organizationId: actor.organizationId, actionCode, targetType, targetRef, metadata });

  const questionContent = (input) => {
    const problems = questionProblems(input, '');
    if (problems.length) invalid('QUESTION_INCOMPLETE', 'Complete the question before saving', problems);
    const { id, points, rubric, ...content } = cleanItem({ ...input, id: 'q', points: 1 });
    return content;
  };
  const describe = (actor, row, extra = {}) => ({ id: row.publicId, status: row.status, revision: Number(row.revision), authorName: row.authorName ?? null, updatedAt: row.updatedAt, canEdit: actor.mayEdit(row), ...extra });
  const toQuestion = (actor, row, content) => describe(actor, row, { type: row.questionType, prompt: row.promptText, skillCode: row.skillCode, options: content.options ?? null, correct: content.correct ?? null, accepted: content.accepted ?? null, explanation: content.explanation ?? null });
  const toRubric = (actor, row, content) => describe(actor, row, { title: row.title, criteria: content.criteria, totalPoints: rubricPoints(content) });
  const toAssessment = (actor, row) => describe(actor, row, { title: row.title, skillCode: row.skillCode, isPractice: Boolean(Number(row.isPractice)), hasUnpublishedChanges: Boolean(Number(row.draftChanged)), versionNo: row.versionNo ? Number(row.versionNo) : null, questionCount: Number(row.questionCount ?? 0) });

  async function details(tx, actor, row) {
    const versions = await repository.listVersions(tx, row.id);
    return {
      ...toAssessment(actor, { ...row, versionNo: versions[0]?.versionNo, questionCount: row.content.items.length }),
      content: row.content,
      problems: publishProblems({ title: row.title, skillCode: row.skillCode, isPractice: row.isPractice, content: row.content }),
      versions: versions.map((version) => ({ versionNo: Number(version.versionNo), title: version.title, totalPoints: Number(version.totalPoints), needsReviewer: Number(version.needsReviewer) === 1, publishedAt: version.publishedAt })),
    };
  }
  const reread = async (tx, actor, publicId) => details(tx, actor, await repository.findAssessment(tx, actor.organizationId, publicId));

  return Object.freeze({
    listQuestions: ({ authContext, scope, query }) => run(authContext, scope, false, async (tx, actor) => {
      const { rows, pagination } = await repository.listQuestions(tx, actor.organizationId, query);
      const contents = await repository.contentsOf(tx, 'questions', rows.map((row) => row.id));
      return { items: rows.map((row) => toQuestion(actor, row, contents.get(String(row.id)))), pagination };
    }),
    createQuestion: ({ authContext, scope, input }) => run(authContext, scope, true, async (tx, actor) => {
      const publicId = randomUUID();
      const content = questionContent(input);
      await repository.insertQuestion(tx, { publicId, organizationId: actor.organizationId, type: input.type, prompt: input.prompt.trim(), skillCode: await checkSkill(tx, input.skillCode), content, userId: actor.userId });
      return toQuestion(actor, await repository.findQuestion(tx, actor.organizationId, publicId), content);
    }),
    updateQuestion: ({ authContext, scope, questionId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findQuestion(tx, actor.organizationId, checkedId(questionId)));
      sameRevision(row, input.revision);
      const content = questionContent(input);
      await repository.updateQuestion(tx, row.id, { type: input.type, prompt: input.prompt.trim(), skillCode: await checkSkill(tx, input.skillCode), content, status: row.status });
      return toQuestion(actor, await repository.findQuestion(tx, actor.organizationId, questionId), content);
    }),
    setQuestionStatus: ({ authContext, scope, questionId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findQuestion(tx, actor.organizationId, checkedId(questionId)));
      sameRevision(row, input.revision);
      await repository.updateQuestion(tx, row.id, { type: row.questionType, prompt: row.promptText, skillCode: row.skillCode, content: row.content, status: input.status });
      return toQuestion(actor, await repository.findQuestion(tx, actor.organizationId, questionId), row.content);
    }),

    listRubrics: ({ authContext, scope, query }) => run(authContext, scope, false, async (tx, actor) => {
      const { rows, pagination } = await repository.listRubrics(tx, actor.organizationId, query);
      const contents = await repository.contentsOf(tx, 'rubrics', rows.map((row) => row.id));
      return { items: rows.map((row) => toRubric(actor, row, contents.get(String(row.id)))), pagination };
    }),
    createRubric: ({ authContext, scope, input }) => run(authContext, scope, true, async (tx, actor) => {
      const problems = rubricProblems(input);
      if (problems.length) invalid('RUBRIC_INCOMPLETE', 'Complete the rubric before saving', problems);
      const publicId = randomUUID();
      await repository.insertRubric(tx, { publicId, organizationId: actor.organizationId, title: input.title.trim(), content: { criteria: input.criteria }, userId: actor.userId });
      return toRubric(actor, await repository.findRubric(tx, actor.organizationId, publicId), { criteria: input.criteria });
    }),
    updateRubric: ({ authContext, scope, rubricId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findRubric(tx, actor.organizationId, checkedId(rubricId)));
      sameRevision(row, input.revision);
      const problems = rubricProblems(input);
      if (problems.length) invalid('RUBRIC_INCOMPLETE', 'Complete the rubric before saving', problems);
      await repository.updateRubric(tx, row.id, { title: input.title.trim(), content: { criteria: input.criteria }, status: row.status });
      return toRubric(actor, await repository.findRubric(tx, actor.organizationId, rubricId), { criteria: input.criteria });
    }),
    setRubricStatus: ({ authContext, scope, rubricId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findRubric(tx, actor.organizationId, checkedId(rubricId)));
      sameRevision(row, input.revision);
      await repository.updateRubric(tx, row.id, { title: row.title, content: row.content, status: input.status });
      return toRubric(actor, await repository.findRubric(tx, actor.organizationId, rubricId), row.content);
    }),

    listAssessments: ({ authContext, scope, query }) => run(authContext, scope, false, async (tx, actor) => {
      const { rows, pagination } = await repository.listAssessments(tx, actor.organizationId, query);
      return { items: rows.map((row) => toAssessment(actor, row)), pagination };
    }),
    /** Platform templates that an organization may copy. */
    listTemplates: ({ authContext, scope, query }) => run(authContext, scope, false, async (tx) => {
      const { rows, pagination } = await repository.listAssessments(tx, null, query, { publishedOnly: true });
      return { items: rows.map((row) => ({ ...toAssessment({ mayEdit: () => false }, row) })), pagination };
    }),
    getAssessment: ({ authContext, scope, assessmentId }) => run(authContext, scope, false, async (tx, actor) => {
      const row = await repository.findAssessment(tx, actor.organizationId, checkedId(assessmentId));
      return row ? details(tx, actor, row) : notFound();
    }),
    createAssessment: ({ authContext, scope, input }) => run(authContext, scope, true, async (tx, actor) => {
      const publicId = randomUUID();
      const isPractice = Boolean(scope.platform && input.isPractice);
      await repository.insertAssessment(tx, { publicId, organizationId: actor.organizationId, title: input.title.trim(), skillCode: await checkSkill(tx, input.skillCode), isPractice, content: EMPTY_CONTENT, userId: actor.userId });
      await audit(tx, actor, 'ASSESSMENT_CREATED', 'assessment', publicId);
      return reread(tx, actor, publicId);
    }),
    saveDraft: ({ authContext, scope, assessmentId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findAssessment(tx, actor.organizationId, checkedId(assessmentId), { lock: true }));
      if (row.status === 'retired') refuse(409, 'ASSESSMENT_RETIRED', 'Restore this assessment before changing it');
      sameRevision(row, input.revision);
      await repository.saveDraft(tx, row.id, { title: input.title.trim(), skillCode: await checkSkill(tx, input.skillCode), isPractice: scope.platform ? input.isPractice ?? row.isPractice : false, content: input.content });
      return reread(tx, actor, assessmentId);
    }),
    publish: ({ authContext, scope, assessmentId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findAssessment(tx, actor.organizationId, checkedId(assessmentId), { lock: true }));
      sameRevision(row, input.revision);
      if (row.status === 'published' && !row.draftChanged) refuse(409, 'NOTHING_TO_PUBLISH', 'There is nothing new to publish');
      const problems = publishProblems(row);
      if (problems.length) invalid('ASSESSMENT_INCOMPLETE', 'Complete the assessment before publishing', problems);
      const content = { ...row.content, instructions: row.content.instructions?.trim() || null, items: row.content.items.map(cleanItem) };
      const versionNo = await repository.insertVersion(tx, { assessmentId: row.id, title: row.title, skillCode: row.skillCode, content, totalPoints: totalPoints(content), needsReviewer: content.items.some(isReviewed), userId: actor.userId });
      await repository.setStatus(tx, row.id, 'published');
      await audit(tx, actor, 'ASSESSMENT_PUBLISHED', 'assessment', assessmentId, { versionNo });
      return reread(tx, actor, assessmentId);
    }),
    /** Retiring stops new assignments; work already assigned goes on. */
    retire: ({ authContext, scope, assessmentId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findAssessment(tx, actor.organizationId, checkedId(assessmentId), { lock: true }));
      sameRevision(row, input.revision);
      if (row.status === 'retired') refuse(409, 'ASSESSMENT_RETIRED', 'This assessment is already retired');
      await repository.setStatus(tx, row.id, 'retired');
      await audit(tx, actor, 'ASSESSMENT_RETIRED', 'assessment', assessmentId);
      return reread(tx, actor, assessmentId);
    }),
    restore: ({ authContext, scope, assessmentId, input }) => run(authContext, scope, true, async (tx, actor) => {
      const row = editable(actor, await repository.findAssessment(tx, actor.organizationId, checkedId(assessmentId), { lock: true }));
      sameRevision(row, input.revision);
      if (row.status !== 'retired') refuse(409, 'STATE_CONFLICT', 'This assessment is not retired');
      await repository.setStatus(tx, row.id, 'draft');
      await audit(tx, actor, 'ASSESSMENT_RESTORED', 'assessment', assessmentId);
      return reread(tx, actor, assessmentId);
    }),
    /** A new draft from an assessment of the same organization, or from a published platform template. */
    copy: ({ authContext, scope, assessmentId }) => run(authContext, scope, true, async (tx, actor) => {
      checkedId(assessmentId);
      let source = await repository.findAssessment(tx, actor.organizationId, assessmentId);
      if (!source && actor.organizationId !== null) {
        const template = await repository.findAssessment(tx, null, assessmentId);
        const version = template?.status === 'published' ? await repository.latestVersion(tx, template.id) : null;
        source = version && { title: version.title, skillCode: version.skillCode, content: version.content, isPractice: false };
      }
      if (!source) notFound();
      const publicId = randomUUID();
      await repository.insertAssessment(tx, { publicId, organizationId: actor.organizationId, title: source.title.slice(0, 160), skillCode: source.skillCode, isPractice: Boolean(scope.platform && source.isPractice), content: source.content, userId: actor.userId });
      await audit(tx, actor, 'ASSESSMENT_CREATED', 'assessment', publicId, { copiedFrom: assessmentId });
      return reread(tx, actor, publicId);
    }),
  });
}
