import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { toMysqlUtcDatetime3 } from '../../shared/date-helpers.js';
import { authorizeOrgMemberInTx } from '../education/education-authz.js';
import { checkedId, notFound, refuse } from './library.service.js';
import { itemPoints } from './assessment.rules.js';

const STAFF = Object.freeze(['instructor', 'mentor', 'org_admin']);
const MINIMUM_GROUP = 10;
const field = (name, issue) => [{ field: name, issue, message: issue }];
const time = (value) => (value === null || value === undefined ? null : new Date(value));
const sql = (value) => (value === null ? null : toMysqlUtcDatetime3(value));

/** Giving an assessment to a class, to chosen learners or to the whole organization, and following it. */
export function createAssignmentService({ dbGateway, repository, libraryRepository, auditWriter, notifications, now = () => new Date() }) {
  const run = (authContext, organizationId, { roles = STAFF, isMutation = false }, work) => dbGateway.withTransaction(async (tx) => work(tx, { ...await authorizeOrgMemberInTx({ tx, authContext, organizationId, allowedRoles: roles, isMutation, AppError }), requestId: authContext.requestId ?? null }));
  const audit = (tx, access, actionCode, publicId, metadata = null) => auditWriter.record({ tx, requestId: access.requestId, actorUserId: access.actorUserId, organizationId: access.organizationId, actionCode, targetType: 'assessment_assignment', targetRef: publicId, metadata });

  async function reviewerFor(tx, access, publicId) {
    if (!publicId) return null;
    const [reviewer] = await repository.findMembers(tx, access.organizationId, [publicId], ['instructor', 'mentor']);
    if (!reviewer) refuse(422, 'REVIEWER_NOT_ALLOWED', 'The reviewer must be an instructor or a mentor of this organization', field('reviewerId', 'REVIEWER_NOT_ALLOWED'));
    return String(reviewer.id);
  }
  /** An Org Admin manages every assignment; an instructor manages those of the classes they teach. */
  async function manageable(tx, access, assignmentId) {
    const assignment = await repository.findAssignment(tx, access.organizationId, checkedId(assignmentId), { lock: true });
    if (!assignment) notFound('Assignment not found');
    if (!access.isOrgAdmin && !(assignment.cohortId && await repository.teachesCohort(tx, access.organizationId, assignment.cohortId, access.actorUserId))) refuse(403, 'FORBIDDEN', 'You do not manage this assignment');
    return assignment;
  }
  const describe = (row) => ({
    id: row.publicId, title: row.title, assessmentId: row.assessmentPublicId, versionNo: Number(row.versionNo), skillCode: row.skillCode, targetType: row.targetType, cohortName: row.cohortName ?? null,
    opensAt: row.opensAt, dueAt: row.dueAt, allowLate: Boolean(Number(row.allowLate)), maxAttempts: Number(row.maxAttempts), note: row.note, status: row.status, needsReviewer: Boolean(Number(row.needsReviewer)), totalPoints: Number(row.totalPoints), createdAt: row.createdAt,
  });

  return Object.freeze({
    choices: ({ authContext, organizationId }) => run(authContext, organizationId, { roles: ['instructor', 'org_admin'] }, async (tx, access) => {
      const { cohorts, reviewers } = await repository.assigningChoices(tx, access.organizationId, { teacherId: access.isOrgAdmin ? null : access.actorUserId });
      return { mayAssignOrganization: access.isOrgAdmin, cohorts: cohorts.map((row) => ({ id: String(row.id), name: row.name, termLabel: row.termLabel, learnerCount: Number(row.learnerCount) })), reviewers };
    }),
    cohortLearners: ({ authContext, organizationId, cohortId }) => run(authContext, organizationId, { roles: ['instructor', 'org_admin'] }, async (tx, access) => {
      const cohort = /^[1-9]\d{0,18}$/u.test(cohortId) ? await repository.findCohort(tx, access.organizationId, cohortId) : null;
      if (!cohort || (!access.isOrgAdmin && !await repository.teachesCohort(tx, access.organizationId, cohortId, access.actorUserId))) notFound('Class not found');
      return repository.learnersOfCohort(tx, cohort.id);
    }),

    create: ({ authContext, organizationId, input }) => run(authContext, organizationId, { roles: ['instructor', 'org_admin'], isMutation: true }, async (tx, access) => {
      const assessment = await libraryRepository.findAssessment(tx, access.organizationId, input.assessmentId, { lock: true });
      if (!assessment) notFound();
      const version = assessment.status === 'published' ? await libraryRepository.latestVersion(tx, assessment.id) : null;
      if (!version) refuse(409, 'ASSESSMENT_NOT_PUBLISHED', 'Publish the assessment before assigning it');
      const { targetType } = input;
      const cohortId = input.cohortId ?? null;
      if (targetType === 'organization' && !access.isOrgAdmin) refuse(403, 'FORBIDDEN', 'Only an organization administrator can assign to everyone');
      if (targetType !== 'organization') {
        if (!cohortId) refuse(422, 'COHORT_REQUIRED', 'Choose a class', field('cohortId', 'COHORT_REQUIRED'));
        const cohort = await repository.findCohort(tx, access.organizationId, cohortId);
        if (!cohort || (!access.isOrgAdmin && !await repository.teachesCohort(tx, access.organizationId, cohortId, access.actorUserId))) refuse(403, 'FORBIDDEN', 'You do not teach this class');
        if (!['planned', 'active'].includes(cohort.status)) refuse(409, 'COHORT_NOT_ACTIVE', 'This class has ended');
      }
      const reviewerUserId = await reviewerFor(tx, access, input.reviewerId);
      const opensAt = time(input.opensAt) ?? now();
      const dueAt = time(input.dueAt);
      if (dueAt && (dueAt <= opensAt || dueAt <= now())) refuse(422, 'DUE_DATE_INVALID', 'The due date must be later than the opening date and later than now', field('dueAt', 'DUE_DATE_INVALID'));
      const people = targetType === 'individual' ? await repository.findMembers(tx, access.organizationId, [...new Set(input.learnerIds ?? [])], ['learner'], cohortId) : [];
      if (targetType === 'individual' && (people.length === 0 || people.length !== new Set(input.learnerIds).size)) refuse(422, 'LEARNERS_REQUIRED', 'Choose learners of this class', field('learnerIds', 'LEARNERS_REQUIRED'));

      const publicId = randomUUID();
      const id = await repository.insertAssignment(tx, { publicId, organizationId: access.organizationId, versionId: version.id, targetType, cohortId: targetType === 'organization' ? null : cohortId, reviewerUserId, opensAt: sql(opensAt), dueAt: sql(dueAt), allowLate: Boolean(input.allowLate && dueAt), maxAttempts: input.maxAttempts ?? 1, note: input.note?.trim() || null, userId: access.actorUserId });
      if (people.length) await repository.insertPeople(tx, id, people.map((person) => person.id));
      if (version.needsReviewer && (await repository.reviewerIds(tx, { cohortId: targetType === 'organization' ? null : cohortId, organizationId: access.organizationId, reviewerUserId })).length === 0) refuse(422, 'REVIEWER_REQUIRED', 'Someone has to grade this work; choose a reviewer', field('reviewerId', 'REVIEWER_REQUIRED'));
      const targets = await repository.targetUserIds(tx, id);
      if (targets.length === 0) refuse(422, 'NO_LEARNERS', 'There is no learner to assign this to', field('cohortId', 'NO_LEARNERS'));
      await notifications.notify(tx, { event: 'ASSESSMENT_ASSIGNED', to: targets, actorUserId: access.actorUserId, organizationId: access.organizationId, subjectRef: publicId, params: { title: version.title, assignmentId: publicId } });
      await audit(tx, access, 'ASSESSMENT_ASSIGNED', publicId, { targetType, learners: targets.length });
      return { ...describe(await repository.findAssignment(tx, access.organizationId, publicId)), learnerCount: targets.length };
    }),

    change: ({ authContext, organizationId, assignmentId, input }) => run(authContext, organizationId, { roles: ['instructor', 'org_admin'], isMutation: true }, async (tx, access) => {
      const assignment = await manageable(tx, access, assignmentId);
      if (assignment.status !== 'open') refuse(409, 'ASSIGNMENT_CLOSED', 'This assignment is closed');
      const dueAt = input.dueAt === undefined ? time(assignment.dueAt) : time(input.dueAt);
      if (input.dueAt && (dueAt <= time(assignment.opensAt) || dueAt <= now())) refuse(422, 'DUE_DATE_INVALID', 'The due date must be later than now', field('dueAt', 'DUE_DATE_INVALID'));
      const reviewerUserId = input.reviewerId === undefined ? assignment.reviewerUserId : await reviewerFor(tx, access, input.reviewerId);
      if (assignment.needsReviewer && (await repository.reviewerIds(tx, { ...assignment, reviewerUserId })).length === 0) refuse(422, 'REVIEWER_REQUIRED', 'Someone has to grade this work; choose a reviewer', field('reviewerId', 'REVIEWER_REQUIRED'));
      await repository.updateAssignment(tx, assignment.id, { dueAt: sql(dueAt), allowLate: (input.allowLate ?? assignment.allowLate) && dueAt !== null, maxAttempts: input.maxAttempts ?? assignment.maxAttempts, reviewerUserId, note: input.note === undefined ? assignment.note : input.note?.trim() || null });
      await audit(tx, access, 'ASSESSMENT_ASSIGNMENT_CHANGED', assignmentId);
      return describe(await repository.findAssignment(tx, access.organizationId, assignmentId));
    }),
    /** Closing stops new attempts. What was handed in can still be graded. */
    close: ({ authContext, organizationId, assignmentId }) => run(authContext, organizationId, { roles: ['instructor', 'org_admin'], isMutation: true }, async (tx, access) => {
      const assignment = await manageable(tx, access, assignmentId);
      if (assignment.status !== 'open') refuse(409, 'ASSIGNMENT_CLOSED', 'This assignment is closed');
      await repository.closeAssignment(tx, assignment.id);
      await audit(tx, access, 'ASSESSMENT_ASSIGNMENT_CLOSED', assignmentId);
      return describe(await repository.findAssignment(tx, access.organizationId, assignmentId));
    }),

    list: ({ authContext, organizationId, query }) => run(authContext, organizationId, {}, async (tx, access) => {
      const { rows, pagination } = await repository.listForStaff(tx, { organizationId: access.organizationId, userId: access.actorUserId, isOrgAdmin: access.isOrgAdmin, query });
      return { items: rows.map((row) => ({ ...describe(row), waitingCount: access.isOrgAdmin ? null : Number(row.waitingCount) })), pagination };
    }),

    /**
     * People who grade see each learner. An Org Admin sees totals only, and scores only when the assignment is
     * closed, everything is graded and at least ten learners are in it: a changing average would give away
     * the score of the last person added.
     */
    get: ({ authContext, organizationId, assignmentId }) => run(authContext, organizationId, {}, async (tx, access) => {
      const assignment = await repository.findAssignment(tx, access.organizationId, checkedId(assignmentId), { content: true });
      if (!assignment) notFound('Assignment not found');
      const mayReview = !access.isOrgAdmin && await repository.mayReview(tx, assignment.id, access.actorUserId);
      if (!mayReview && !access.isOrgAdmin) notFound('Assignment not found');
      const results = await repository.resultsOf(tx, assignment.id);
      const targets = await repository.targetUserIds(tx, assignment.id);
      const shown = mayReview || (assignment.status === 'closed' && results.waiting === 0 && results.learners >= MINIMUM_GROUP);
      const canManage = access.isOrgAdmin || Boolean(assignment.cohortId && await repository.teachesCohort(tx, access.organizationId, assignment.cohortId, access.actorUserId));
      const cohort = assignment.cohortId ? await repository.findCohort(tx, access.organizationId, assignment.cohortId) : null;
      const reviewer = assignment.reviewerUserId ? await repository.findReviewer(tx, assignment) : null;
      const items = mayReview ? new Map((await repository.itemResults(tx, assignment.id)).map((row) => [row.itemId, row])) : new Map();
      return {
        ...describe({ ...assignment, cohortName: cohort?.name }),
        canManage, canReview: mayReview, reviewer, learnerCount: targets.length,
        results: shown ? { learners: results.learners, averagePct: results.averagePct === null ? null : Math.round(results.averagePct * 10) / 10, passed: results.passed } : null,
        resultsHidden: !shown,
        items: mayReview ? assignment.content.items.map((item) => ({ id: item.id, prompt: item.prompt, type: item.type, points: itemPoints(item), answers: Number(items.get(item.id)?.answers ?? 0), averagePoints: items.has(item.id) ? Math.round(Number(items.get(item.id).averagePoints ?? 0) * 100) / 100 : null })) : null,
        learners: mayReview ? (await repository.progressOf(tx, assignment.id)).map((row) => ({ learnerId: row.learnerId, learnerName: row.learnerName, attemptId: row.status && row.status !== 'in_progress' ? row.attemptId : null, attemptNo: row.attemptNo === null ? null : Number(row.attemptNo), status: row.status ?? 'not_started', submittedAt: row.submittedAt, isLate: Number(row.isLate) === 1, scorePct: row.scorePct === null ? null : Number(row.scorePct), passed: row.passed === null ? null : Number(row.passed) === 1 })) : null,
      };
    }),

    /** Reminds learners once, a day before the due date. Called by the maintenance runner. */
    async remindDueSoon({ limit = 50 } = {}) {
      return dbGateway.withTransaction(async (tx) => {
        const due = await repository.lockDueSoon(tx, limit);
        for (const assignment of due) {
          await notifications.notify(tx, { event: 'ASSESSMENT_DUE_SOON', to: await repository.learnersWithoutWork(tx, assignment.id), organizationId: assignment.organizationId, subjectRef: assignment.publicId, params: { title: assignment.title, assignmentId: assignment.publicId } });
          await repository.markReminded(tx, assignment.id);
        }
        return due.length;
      });
    },
  });
}
