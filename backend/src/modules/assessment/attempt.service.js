import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { toMysqlUtcDatetime3 } from '../../shared/date-helpers.js';
import { authorizeOrgMemberInTx } from '../education/education-authz.js';
import { autoPoints, isReviewed, itemPoints, learnerItems, normalizeAnswer, pointsFromRubric, summarize, totalPoints } from './assessment.rules.js';
import { refreshAssessedSkill, skillOfPass } from './assessed-skill.js';
import { checkedId, notFound, refuse } from './library.service.js';

const LEARNER = Object.freeze(['learner']);
const REVIEWERS = Object.freeze(['instructor', 'mentor']);
// The browser may need a moment to send the last answer when the time runs out.
const GRACE_MS = 30_000;
const issue = (field, code) => [{ field, issue: code, message: code }];

/** Taking an assigned assessment and grading it. The server alone decides time, attempts and scores. */
export function createAttemptService({ dbGateway, repository, assignmentRepository, fileService, auditWriter, notifications, now = () => new Date() }) {
  const run = (authContext, organizationId, roles, isMutation, work) => dbGateway.withTransaction(async (tx) => work(tx, { ...await authorizeOrgMemberInTx({ tx, authContext, organizationId, allowedRoles: roles, isMutation, AppError }), requestId: authContext.requestId ?? null }));
  const pastDue = (assignment) => assignment.dueAt !== null && now() > new Date(assignment.dueAt);
  const timeIsUp = (attempt, grace = 0) => attempt.deadlineAt !== null && now().getTime() > new Date(attempt.deadlineAt).getTime() + grace;
  /** Correct answers appear once nobody can hand this work in any more. */
  const finished = (assignment) => assignment.status === 'closed' || (pastDue(assignment) && !assignment.allowLate);

  /** What stops the learner from starting now, or null. */
  function startProblem(assignment, attempts) {
    const [last] = attempts;
    if (assignment.status !== 'open') return 'ASSIGNMENT_CLOSED';
    if (now() < new Date(assignment.opensAt)) return 'ASSIGNMENT_NOT_OPEN';
    if (last?.status === 'submitted') return 'ATTEMPT_WAITING_REVIEW';
    const extra = attempts.filter((attempt) => attempt.status === 'redo_requested').length;
    if (attempts.length >= assignment.maxAttempts + extra) return 'NO_ATTEMPTS_LEFT';
    // A redo that a reviewer asked for stays possible after the due date.
    if (pastDue(assignment) && !assignment.allowLate && last?.status !== 'redo_requested') return 'ASSIGNMENT_PAST_DUE';
    return null;
  }

  const describeAttempt = (attempt) => ({
    id: attempt.publicId, attemptNo: attempt.attemptNo, status: attempt.status, startedAt: attempt.startedAt, deadlineAt: attempt.deadlineAt, submittedAt: attempt.submittedAt, isLate: attempt.isLate,
    returnedAt: attempt.returnedAt, points: attempt.returnedAt ? attempt.points : null, scorePct: attempt.returnedAt ? attempt.scorePct : null, passed: attempt.returnedAt ? attempt.passed : null, feedback: attempt.returnedAt ? attempt.feedback : null, reviewerName: attempt.returnedAt ? attempt.reviewerName : null,
  });
  const summarizeAssignment = (assignment) => ({ id: assignment.publicId, title: assignment.title, dueAt: assignment.dueAt, allowLate: assignment.allowLate, status: assignment.status, note: assignment.note, instructions: assignment.content.instructions, passPct: assignment.content.passPct, timeLimitMinutes: assignment.content.timeLimitMinutes, totalPoints: totalPoints(assignment.content), questionCount: assignment.content.items.length, maxAttempts: assignment.maxAttempts, needsReviewer: assignment.needsReviewer });

  /** Hands the attempt in: scores what the system can score, and returns it at once when nobody has to read it. */
  async function submit(tx, assignment, attempt) {
    const submittedAt = timeIsUp(attempt) ? new Date(attempt.deadlineAt) : now();
    const isLate = assignment.dueAt !== null && submittedAt > new Date(assignment.dueAt);
    await repository.markSubmitted(tx, attempt.id, { submittedAt: toMysqlUtcDatetime3(submittedAt), isLate });
    const answers = await repository.answers(tx, attempt.id);
    const points = [];
    for (const item of assignment.content.items) {
      const given = answers.get(item.id);
      const earned = autoPoints(item, given?.answer ?? null, { hasFile: Boolean(given?.storedFileId) });
      points.push(earned);
      if (earned !== null) await repository.saveScore(tx, { attemptId: attempt.id, itemId: item.id, points: earned, scoredBy: 'system' });
    }
    if (assignment.needsReviewer) {
      const reviewers = await assignmentRepository.reviewerIds(tx, assignment);
      await notifications.notify(tx, { event: 'ASSESSMENT_WAITING_REVIEW', to: reviewers.filter((id) => id !== String(attempt.learnerUserId)), organizationId: assignment.organizationId, subjectRef: assignment.publicId, params: { title: assignment.title, assignmentId: assignment.publicId } });
      return;
    }
    const { points: earned, scorePct, passed } = summarize(assignment.content, points);
    await repository.markReturned(tx, attempt.id, { status: 'returned', reviewerUserId: null, feedback: null, points: earned, scorePct, passed });
  }

  async function learnerAssignment(tx, access, assignmentId, { lock = false } = {}) {
    const assignment = await assignmentRepository.findAssignment(tx, access.organizationId, checkedId(assignmentId), { content: true });
    if (!assignment) notFound('Assignment not found');
    let attempts = await repository.ofLearner(tx, assignment.id, access.actorUserId, { lock });
    if (attempts.length === 0 && !await assignmentRepository.isTarget(tx, assignment.id, access.actorUserId)) notFound('Assignment not found');
    const open = attempts.find((attempt) => attempt.status === 'in_progress');
    if (open && timeIsUp(open, GRACE_MS)) {
      const [locked] = (await repository.ofLearner(tx, assignment.id, access.actorUserId, { lock: true })).filter((attempt) => attempt.id === open.id && attempt.status === 'in_progress');
      if (locked) await submit(tx, assignment, locked);
      attempts = await repository.ofLearner(tx, assignment.id, access.actorUserId);
    }
    return { assignment, attempts };
  }

  async function ownAttempt(tx, access, attemptId, { lock = false } = {}) {
    const attempt = await repository.find(tx, access.organizationId, checkedId(attemptId), { lock });
    if (!attempt || String(attempt.learnerUserId) !== access.actorUserId) notFound('Attempt not found');
    const assignment = await assignmentRepository.findAssignment(tx, access.organizationId, attempt.assignmentPublicId, { content: true });
    return { attempt, assignment };
  }
  async function learnerView(tx, assignment, attempt) {
    const answers = await repository.answers(tx, attempt.id);
    const returned = attempt.returnedAt !== null;
    const counts = returned && attempt.passed && assignment.needsReviewer && assignment.skillCode;
    return {
      ...describeAttempt(attempt),
      now: now(),
      assignment: summarizeAssignment(assignment),
      assessedSkill: counts ? await skillOfPass(tx, { learnerUserId: attempt.learnerUserId, skillCode: assignment.skillCode }) : null,
      answersShown: returned && assignment.content.showAnswers && finished(assignment),
      items: learnerItems(assignment.content, { withAnswers: returned && assignment.content.showAnswers && finished(assignment) }).map((item) => {
        const given = answers.get(item.id);
        return { ...item, answer: given?.answer ?? null, file: given?.file ?? null, ...(returned ? { earned: given?.points ?? null, comment: given?.comment ?? null, rubricScores: given?.rubricScores ?? null } : {}) };
      }),
    };
  }
  const writable = (assignment, attempt) => {
    if (attempt.status !== 'in_progress') refuse(409, 'ATTEMPT_ALREADY_SUBMITTED', 'This attempt has been handed in');
    if (timeIsUp(attempt, GRACE_MS)) refuse(409, 'ATTEMPT_TIME_UP', 'The time for this attempt is over');
  };
  const itemOf = (assignment, itemId) => assignment.content.items.find((item) => item.id === itemId) ?? notFound('Question not found');

  async function reviewable(tx, access, attemptId, { lock = false } = {}) {
    const attempt = await repository.find(tx, access.organizationId, checkedId(attemptId), { lock });
    if (!attempt || attempt.status === 'in_progress' || !await assignmentRepository.mayReview(tx, attempt.assignmentId, access.actorUserId)) notFound('Attempt not found');
    if (String(attempt.learnerUserId) === access.actorUserId) refuse(403, 'SELF_REVIEW_FORBIDDEN', 'You cannot grade your own work');
    return { attempt, assignment: await assignmentRepository.findAssignment(tx, access.organizationId, attempt.assignmentPublicId, { content: true }) };
  }
  async function reviewerView(tx, assignment, attempt) {
    const answers = await repository.answers(tx, attempt.id);
    return {
      ...describeAttempt({ ...attempt, returnedAt: attempt.returnedAt ?? null }),
      feedback: attempt.feedback, revision: attempt.revision, learnerName: attempt.learnerName, assignment: summarizeAssignment(assignment), answersRemoved: attempt.redactedAt !== null,
      items: learnerItems(assignment.content, { withAnswers: true }).map((item) => {
        const given = answers.get(item.id);
        return { ...item, answer: given?.answer ?? null, file: given?.file ?? null, earned: given?.points ?? null, comment: given?.comment ?? null, rubricScores: given?.rubricScores ?? null, scoredBy: given?.scoredBy ?? null };
      }),
    };
  }

  const service = {
    listMine: ({ authContext, organizationId }) => run(authContext, organizationId, LEARNER, false, async (tx, access) => (await assignmentRepository.listForLearner(tx, access.organizationId, access.actorUserId)).map((row) => ({
      id: row.publicId, title: row.title, cohortName: row.cohortName, opensAt: row.opensAt, dueAt: row.dueAt, allowLate: row.allowLate, status: row.status, needsReviewer: row.needsReviewer, totalPoints: row.totalPoints, maxAttempts: row.maxAttempts,
      attemptCount: Number(row.attemptCount), lastAttemptId: row.lastAttemptId, lastStatus: row.lastStatus ?? 'not_started', bestPct: row.bestPct === null ? null : Number(row.bestPct), passed: row.passed === null ? null : Number(row.passed) === 1,
    }))),
    getMine: ({ authContext, organizationId, assignmentId }) => run(authContext, organizationId, LEARNER, false, async (tx, access) => {
      const { assignment, attempts } = await learnerAssignment(tx, access, assignmentId);
      const open = attempts.find((attempt) => attempt.status === 'in_progress');
      return { ...summarizeAssignment(assignment), opensAt: assignment.opensAt, now: now(), openAttemptId: open?.publicId ?? null, cannotStart: open ? null : startProblem(assignment, attempts), attempts: attempts.map(describeAttempt) };
    }),
    start: ({ authContext, organizationId, assignmentId }) => run(authContext, organizationId, LEARNER, true, async (tx, access) => {
      // The learner's own row is the queue: two presses of "start" cannot open two attempts.
      await tx.execute('SELECT id FROM org_memberships WHERE id = ? FOR UPDATE', [access.membershipId]);
      const { assignment, attempts } = await learnerAssignment(tx, access, assignmentId, { lock: true });
      let current = attempts.find((attempt) => attempt.status === 'in_progress');
      if (!current) {
        const problem = startProblem(assignment, attempts);
        if (problem) refuse(409, problem, 'This assignment cannot be started now');
        if (!await assignmentRepository.isTarget(tx, assignment.id, access.actorUserId)) refuse(403, 'FORBIDDEN', 'This assignment is no longer yours');
        const startedAt = now();
        const limits = [
          assignment.content.timeLimitMinutes ? startedAt.getTime() + assignment.content.timeLimitMinutes * 60_000 : null,
          assignment.dueAt && !assignment.allowLate && !pastDue(assignment) ? new Date(assignment.dueAt).getTime() : null,
        ].filter((value) => value !== null);
        const publicId = randomUUID();
        await repository.insert(tx, { publicId, assignmentId: assignment.id, userId: access.actorUserId, attemptNo: (attempts[0]?.attemptNo ?? 0) + 1, startedAt: toMysqlUtcDatetime3(startedAt), deadlineAt: limits.length ? toMysqlUtcDatetime3(new Date(Math.min(...limits))) : null });
        current = await repository.find(tx, access.organizationId, publicId);
      }
      return learnerView(tx, assignment, current);
    }),
    getAttempt: ({ authContext, organizationId, attemptId }) => run(authContext, organizationId, LEARNER, false, async (tx, access) => {
      const found = await ownAttempt(tx, access, attemptId);
      if (found.attempt.status === 'in_progress' && timeIsUp(found.attempt, GRACE_MS)) {
        const locked = await ownAttempt(tx, access, attemptId, { lock: true });
        if (locked.attempt.status === 'in_progress') await submit(tx, locked.assignment, locked.attempt);
        return learnerView(tx, locked.assignment, (await ownAttempt(tx, access, attemptId)).attempt);
      }
      return learnerView(tx, found.assignment, found.attempt);
    }),
    saveAnswer: ({ authContext, organizationId, attemptId, itemId, input }) => run(authContext, organizationId, LEARNER, true, async (tx, access) => {
      const { attempt, assignment } = await ownAttempt(tx, access, attemptId, { lock: true });
      writable(assignment, attempt);
      const item = itemOf(assignment, itemId);
      const previous = (await repository.answers(tx, attempt.id)).get(itemId);
      let answer = null;
      let storedFileId = null;
      if (item.type === 'file' && input.answer?.fileId) {
        if (previous?.file?.fileId === input.answer.fileId) return { saved: true, savedAt: now() };
        storedFileId = (await fileService.attach(tx, { fileId: input.answer.fileId, ownerUserId: access.actorUserId, purpose: 'answer_file', field: 'answer' })).id;
      } else {
        try { answer = normalizeAnswer(item, input.answer); } catch (error) {
          if (!error.answerIssue) throw error;
          refuse(422, 'ANSWER_INVALID', 'The answer does not fit the question', issue('answer', 'ANSWER_INVALID'));
        }
      }
      await repository.saveAnswer(tx, { attemptId: attempt.id, itemId, answer, storedFileId });
      if (previous?.storedFileId) await fileService.markDeleted(tx, previous.storedFileId);
      return { saved: true, savedAt: now() };
    }),
    /** Checked before the bytes are read, so that nobody can fill the disk through work that is not theirs. */
    checkUpload: ({ authContext, organizationId, attemptId }) => run(authContext, organizationId, LEARNER, true, async (tx, access) => {
      const { attempt, assignment } = await ownAttempt(tx, access, attemptId);
      writable(assignment, attempt);
      if (!assignment.content.items.some((item) => item.type === 'file')) refuse(409, 'FILE_PURPOSE_INVALID', 'This work takes no file');
      return { organizationId: access.organizationId };
    }),
    submit: ({ authContext, organizationId, attemptId }) => run(authContext, organizationId, LEARNER, true, async (tx, access) => {
      const { attempt, assignment } = await ownAttempt(tx, access, attemptId, { lock: true });
      // A second press gets the first answer.
      if (attempt.status === 'in_progress') await submit(tx, assignment, attempt);
      return learnerView(tx, assignment, (await ownAttempt(tx, access, attemptId)).attempt);
    }),

    queue: ({ authContext, organizationId, query }) => run(authContext, organizationId, REVIEWERS, false, async (tx, access) => {
      const { rows, pagination } = await assignmentRepository.listQueue(tx, { organizationId: access.organizationId, userId: access.actorUserId, query });
      return { items: rows.map(({ id, ...row }) => ({ ...row, attemptNo: Number(row.attemptNo), isLate: Number(row.isLate) === 1 })), pagination };
    }),
    getForReview: ({ authContext, organizationId, attemptId }) => run(authContext, organizationId, REVIEWERS, false, async (tx, access) => {
      const { attempt, assignment } = await reviewable(tx, access, attemptId);
      return reviewerView(tx, assignment, attempt);
    }),
    review: ({ authContext, organizationId, attemptId, input }) => run(authContext, organizationId, REVIEWERS, true, async (tx, access) => {
      const { attempt, assignment } = await reviewable(tx, access, attemptId, { lock: true });
      if (attempt.revision !== input.revision) refuse(409, 'STALE_REVISION', 'Someone graded this after you opened it');
      if (attempt.status === 'redo_requested') refuse(409, 'STATE_CONFLICT', 'The learner has been asked to do this again');
      if (attempt.status === 'returned' && input.decision !== 'return') refuse(409, 'STATE_CONFLICT', 'This work has been returned; you can only correct the grade');
      if (new Set(input.items.map((entry) => entry.itemId)).size !== input.items.length) refuse(422, 'VALIDATION_ERROR', 'Each question may appear once');
      const feedback = input.feedback?.trim() || null;
      const answers = await repository.answers(tx, attempt.id);
      for (const entry of input.items) {
        const item = itemOf(assignment, entry.itemId);
        const given = answers.get(item.id);
        const comment = entry.comment?.trim() || null;
        let points = given?.points ?? null;
        let scoredBy = given?.scoredBy ?? null;
        let rubricScores = null;
        if (item.rubric) {
          rubricScores = entry.rubricScores ?? null;
          points = rubricScores ? pointsFromRubric(item.rubric, rubricScores) : points;
          scoredBy = rubricScores ? 'reviewer' : scoredBy;
        } else if (entry.points !== undefined && entry.points !== null && entry.points !== points) {
          // Choices are scored by the system only; a short answer may be right in words nobody listed.
          if (!isReviewed(item) && item.type !== 'short_answer') refuse(422, 'POINTS_NOT_ALLOWED', 'This question is scored by the system', issue(`items.${entry.itemId}`, 'POINTS_NOT_ALLOWED'));
          if (entry.points > itemPoints(item)) refuse(422, 'POINTS_TOO_HIGH', 'More points than the question is worth', issue(`items.${entry.itemId}`, 'POINTS_TOO_HIGH'));
          points = entry.points;
          scoredBy = 'reviewer';
        }
        await repository.saveScore(tx, { attemptId: attempt.id, itemId: item.id, points, scoredBy, rubricScores, comment });
      }
      if (input.decision === 'save') {
        await repository.saveFeedback(tx, attempt.id, feedback);
        return reviewerView(tx, assignment, await repository.find(tx, access.organizationId, attemptId));
      }
      if (input.decision === 'redo') {
        if (!feedback) refuse(422, 'FEEDBACK_REQUIRED', 'Say what has to be done again', issue('feedback', 'FEEDBACK_REQUIRED'));
        if (assignment.status !== 'open') refuse(409, 'ASSIGNMENT_CLOSED', 'This assignment is closed');
        await repository.markReturned(tx, attempt.id, { status: 'redo_requested', reviewerUserId: access.actorUserId, feedback, points: null, scorePct: null, passed: null });
      } else {
        const saved = await repository.answers(tx, attempt.id);
        const missing = assignment.content.items.filter((item) => (saved.get(item.id)?.points ?? null) === null);
        if (missing.length) refuse(422, 'GRADING_INCOMPLETE', 'Grade every question before returning', missing.map((item) => ({ field: `items.${item.id}`, issue: 'POINTS_REQUIRED', message: 'POINTS_REQUIRED' })));
        const { points, scorePct, passed } = summarize(assignment.content, assignment.content.items.map((item) => saved.get(item.id).points));
        await repository.markReturned(tx, attempt.id, { status: 'returned', reviewerUserId: access.actorUserId, feedback, points, scorePct, passed });
        if (assignment.skillCode && assignment.needsReviewer) await refreshAssessedSkill(tx, { learnerUserId: attempt.learnerUserId, skillCode: assignment.skillCode });
      }
      await notifications.notify(tx, { event: 'ASSESSMENT_RETURNED', to: attempt.learnerUserId, actorUserId: access.actorUserId, organizationId: access.organizationId, subjectRef: attempt.publicId, params: { title: assignment.title, assignmentId: assignment.publicId, status: input.decision === 'redo' ? 'redo' : 'returned' } });
      await auditWriter.record({ tx, requestId: access.requestId, actorUserId: access.actorUserId, organizationId: access.organizationId, actionCode: input.decision === 'redo' ? 'ASSESSMENT_REDO_REQUESTED' : attempt.status === 'returned' ? 'ASSESSMENT_GRADE_CORRECTED' : 'ASSESSMENT_GRADED', targetType: 'assessment_attempt', targetRef: attempt.publicId });
      return reviewerView(tx, assignment, await repository.find(tx, access.organizationId, attemptId));
    }),

    /** Hands in attempts whose time ran out while nobody was looking. Called by the maintenance runner. */
    async submitExpired({ limit = 100 } = {}) {
      const expired = await dbGateway.withConnection((tx) => repository.expired(tx, limit));
      let done = 0;
      for (const { publicId, assignmentPublicId } of expired) {
        await dbGateway.withTransaction(async (tx) => {
          const [[owner]] = await tx.execute('SELECT organization_id AS organizationId FROM assessment_assignments WHERE public_id = ?', [assignmentPublicId]);
          const attempt = await repository.find(tx, owner.organizationId, publicId, { lock: true });
          if (attempt.status !== 'in_progress') return;
          await submit(tx, await assignmentRepository.findAssignment(tx, owner.organizationId, assignmentPublicId, { content: true }), attempt);
          done += 1;
        });
      }
      return done;
    },
    /** File policy: someone who grades the attempt may open its files, once it has been handed in. */
    async mayOpenAnswerFile(tx, { viewerUserId, file }) {
      const owner = await repository.answerFileAssignment(tx, file.id);
      if (!owner || owner.status === 'in_progress') return false;
      try {
        await authorizeOrgMemberInTx({ tx, authContext: { userId: viewerUserId }, organizationId: owner.organizationPublicId, allowedRoles: REVIEWERS, AppError });
      } catch { return false; }
      return assignmentRepository.mayReview(tx, owner.assignmentId, String(viewerUserId));
    },
  };
  return Object.freeze(service);
}
