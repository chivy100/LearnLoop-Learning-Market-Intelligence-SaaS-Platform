import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { applyRetention } from '../../src/modules/organization/data-retention.js';
import { createAuditWriter } from '../../src/modules/trust-governance/audit-writer.js';
import { integrationOptions, startJourney } from '../helpers/http-journey.js';

const options = [{ id: 'a', text: 'WHERE' }, { id: 'b', text: 'HAVING' }];
const rubric = { title: 'Design', criteria: [{ id: 'c1', name: 'Clear', levels: [{ id: 'l0', label: 'No', points: 0 }, { id: 'l1', label: 'Yes', points: 6 }] }] };
const items = [
  { id: 'q1', type: 'single', prompt: 'Filters rows', points: 2, options, correct: ['a'], explanation: 'WHERE runs first' },
  { id: 'q2', type: 'short_answer', prompt: 'Name it', points: 2, accepted: ['index'] },
  { id: 'q3', type: 'essay', prompt: 'Explain', points: 0, rubric },
];
const content = (over = {}) => ({ instructions: 'Read first', passPct: 70, timeLimitMinutes: null, showAnswers: true, items, ...over });

async function setUp(t, { learners = ['lan', 'minh'], ...options_ } = {}) {
  const j = await startJourney(t, options_);
  const people = {};
  for (const label of ['admin', 'orgadmin', 'teacher', 'mentor', 'stranger', ...learners]) people[label] = await j.join(label);
  await j.makePlatformAdmins(people.admin);
  const skillCode = `qa-test-${j.run}`;
  await j.db.withTransaction((tx) => tx.execute("INSERT INTO canonical_skills (code, name, status) VALUES (?, ?, 'active')", [skillCode, `QA_TEST_ ${j.run}`]));
  const room = await j.openClass({ admin: people.admin, orgAdmin: people.orgadmin, teacher: people.teacher, learners: learners.map((name) => people[name]) });
  await j.post(people.orgadmin, `/orgs/${room.orgId}/members`, { email: people.mentor.email, roles: ['mentor'], reason: 'Helps' });
  const base = `/orgs/${room.orgId}/assessments`;
  async function publish(who, over = {}, title = 'SQL check') {
    const draft = await j.post(who, `${base}/library`, { title, skillCode });
    const saved = await j.put(who, `${base}/library/${draft.id}/draft`, { title, skillCode, revision: draft.revision, content: content(over) });
    return j.post(who, `${base}/library/${draft.id}/publish`, { revision: saved.revision });
  }
  const assign = (who, assessmentId, over = {}, options__) => j.post(who, `${base}/assignments`, { assessmentId, targetType: 'cohort', cohortId: room.cohortId, dueAt: new Date(Date.now() + 86_400_000).toISOString(), ...over }, options__);
  return { ...j, ...people, ...room, base, skillCode, publish, assign };
}
const errorOf = (code) => (error) => assert.equal(error.code, code, JSON.stringify(error));

test('an assessment is written, published, assigned, taken, graded and counted', integrationOptions, async (t) => {
  const s = await setUp(t);
  const { base, skillCode, teacher, lan, minh, orgadmin, mentor, stranger } = s;
  // Writing: a half-finished draft can be saved but not published, and an old copy cannot overwrite a newer one.
  const draft = await s.post(teacher, `${base}/library`, { title: 'SQL check', skillCode });
  assert.equal(draft.status, 'draft');
  errorOf('ASSESSMENT_INCOMPLETE')(await s.post(teacher, `${base}/library/${draft.id}/publish`, { revision: draft.revision }, { status: 422 }));
  const saved = await s.put(teacher, `${base}/library/${draft.id}/draft`, { title: 'SQL check', skillCode, revision: draft.revision, content: content() });
  errorOf('STALE_REVISION')(await s.put(teacher, `${base}/library/${draft.id}/draft`, { title: 'Old', skillCode: null, revision: draft.revision, content: content() }, { status: 409 }));
  const published = await s.post(teacher, `${base}/library/${draft.id}/publish`, { revision: saved.revision });
  assert.deepEqual([published.status, published.versions[0].versionNo, published.versions[0].totalPoints, published.versions[0].needsReviewer], ['published', 1, 10, true]);
  await s.get(stranger, `${base}/library`, { status: [403, 404] });
  await s.get(lan, `${base}/library`, { status: 403 });

  const assignment = await s.assign(teacher, draft.id);
  assert.equal(assignment.learnerCount, 2);
  await s.assign(lan, draft.id, {}, { status: 403 });
  assert.equal((await s.get(lan, '/me/notifications')).some((notice) => notice.event === 'ASSESSMENT_ASSIGNED'), true);

  // Later edits do not reach work already assigned.
  const edited = await s.put(teacher, `${base}/library/${draft.id}/draft`, { title: 'SQL check 2', skillCode: null, revision: published.revision, content: content({ items: [items[0]] }) });
  await s.post(teacher, `${base}/library/${draft.id}/publish`, { revision: edited.revision });

  // Taking it.
  const mine = await s.get(lan, `${base}/mine`);
  assert.deepEqual([mine.length, mine[0].title, mine[0].lastStatus], [1, 'SQL check', 'not_started']);
  const [first, second] = await Promise.all([s.post(lan, `${base}/mine/${assignment.id}/start`), s.post(lan, `${base}/mine/${assignment.id}/start`)]);
  assert.equal(first.id, second.id, 'two presses open one attempt');
  assert.equal(first.items.length, 3);
  assert.equal(JSON.stringify(first).includes('WHERE runs first'), false);
  assert.equal(JSON.stringify(first).includes('"accepted"'), false);
  const answer = (who, id, item, value, status) => s.put(who, `${base}/attempts/${id}/answers/${item}`, { answer: value }, status ? { status } : undefined);
  await answer(lan, first.id, 'q1', 'a');
  await answer(lan, first.id, 'q2', ' INDEX ');
  await answer(lan, first.id, 'q3', 'My words');
  await answer(lan, first.id, 'q1', 'zzz', 422);
  await answer(lan, first.id, 'nope', 'a', 404);
  await answer(minh, first.id, 'q1', 'b', 404);
  await s.get(teacher, `${base}/reviews/${first.id}`, { status: 404 });
  const [sent, sentTwice] = await Promise.all([s.post(lan, `${base}/attempts/${first.id}/submit`), s.post(lan, `${base}/attempts/${first.id}/submit`)]);
  assert.deepEqual([sent.status, sentTwice.status, sent.scorePct], ['submitted', 'submitted', null]);
  await answer(lan, first.id, 'q1', 'b', 409);

  // Grading: the class teacher does; an Org Admin, a mentor who was not named and a classmate do not.
  assert.equal((await s.get(teacher, `${base}/reviews`)).length, 1);
  assert.equal((await s.get(mentor, `${base}/reviews`)).length, 0);
  await s.get(mentor, `${base}/reviews/${first.id}`, { status: 404 });
  await s.get(orgadmin, `${base}/reviews/${first.id}`, { status: 403 });
  await s.get(minh, `${base}/reviews/${first.id}`, { status: 403 });
  const work = await s.get(teacher, `${base}/reviews/${first.id}`);
  assert.deepEqual(work.items.map((item) => item.earned), [2, 2, null]);
  const review = (revision, over = {}, status = 200) => s.put(teacher, `${base}/reviews/${first.id}`, { revision, decision: 'return', feedback: 'Well done', items: [{ itemId: 'q3', rubricScores: { c1: 'l1' }, comment: 'Clear' }], ...over }, { status });
  errorOf('GRADING_INCOMPLETE')(await review(work.revision, { items: [] }, 422));
  errorOf('POINTS_NOT_ALLOWED')(await review(work.revision, { items: [{ itemId: 'q1', points: 0 }] }, 422));
  const nodeSkill = async () => {
    const [[row]] = await s.db.withConnection((tx) => tx.execute("SELECT us.verification_status AS status, us.assessed_by AS assessedBy FROM user_skills us JOIN canonical_skills cs ON cs.id = us.canonical_skill_id JOIN users u ON u.id = us.owner_user_id WHERE u.public_id = ? AND cs.code = ?", [lan.publicId, skillCode]));
    return row ? { ...row } : null;
  };
  const graded = await review(work.revision);
  assert.deepEqual([graded.status, graded.scorePct, graded.passed], ['returned', 100, true]);
  errorOf('STALE_REVISION')(await review(work.revision, {}, 409));

  // The result, the notice and the skill, which counts because a person graded it.
  const result = await s.get(lan, `${base}/attempts/${first.id}`);
  assert.deepEqual([result.scorePct, result.feedback, result.items[2].comment, result.answersShown], [100, 'Well done', 'Clear', false]);
  assert.equal((await s.get(lan, '/me/notifications')).some((notice) => notice.event === 'ASSESSMENT_RETURNED'), true);
  const [[canonical]] = await s.db.withConnection((tx) => tx.execute('SELECT id, name FROM canonical_skills WHERE code = ?', [skillCode]));
  assert.deepEqual(result.assessedSkill, { name: canonical.name, inProfile: false });
  assert.equal((await s.post(lan, '/growth/skills', { canonicalSkillId: String(canonical.id) })).verificationStatus, 'assessed');
  assert.deepEqual(await nodeSkill(), { status: 'assessed', assessedBy: 'assignment' });
  assert.equal((await s.get(lan, `${base}/attempts/${first.id}`)).assessedSkill.inProfile, true);
  const corrected = await review(graded.revision, { items: [{ itemId: 'q3', rubricScores: { c1: 'l0' } }] });
  assert.deepEqual([corrected.scorePct, corrected.passed], [40, false]);
  assert.deepEqual(await nodeSkill(), { status: 'self_reported', assessedBy: null });
  assert.equal((await s.get(lan, `${base}/attempts/${first.id}`)).assessedSkill, null);

  // Following it.
  const seen = await s.get(teacher, `${base}/assignments/${assignment.id}`);
  assert.deepEqual([seen.learners.length, seen.learners.filter((row) => row.status === 'returned').length, seen.items.length], [2, 1, 3]);
  const total = await s.get(orgadmin, `${base}/assignments/${assignment.id}`);
  assert.deepEqual([total.learners, total.items, total.results, total.resultsHidden], [null, null, null, true]);
  await s.get(lan, `${base}/assignments/${assignment.id}`, { status: 403 });
  await s.get(mentor, `${base}/assignments/${assignment.id}`, { status: 404 });
  await s.post(teacher, `${base}/assignments/${assignment.id}/close`);
  errorOf('ASSIGNMENT_CLOSED')(await s.post(minh, `${base}/mine/${assignment.id}/start`, {}, { status: 409 }));
  assert.equal((await s.get(lan, `${base}/attempts/${first.id}`)).answersShown, true);
});

test('doing it again, attempts, time and who may grade follow the rules', integrationOptions, async (t) => {
  const s = await setUp(t);
  const { base, teacher, lan, minh, mentor, orgadmin } = s;
  const essay = await s.publish(teacher);
  const start = (who, id, status) => s.post(who, `${base}/mine/${id}/start`, {}, status ? { status } : undefined);
  const submit = (who, id) => s.post(who, `${base}/attempts/${id}/submit`);

  // A named mentor grades one learner's work; losing the role ends that at once.
  errorOf('REVIEWER_REQUIRED')(await s.assign(orgadmin, essay.id, { targetType: 'organization', cohortId: null }, { status: 422 }));
  await s.assign(teacher, essay.id, { targetType: 'organization', cohortId: null }, { status: 403 });
  errorOf('LEARNERS_REQUIRED')(await s.assign(teacher, essay.id, { targetType: 'individual', learnerIds: [mentor.publicId] }, { status: 422 }));
  const single = await s.assign(orgadmin, essay.id, { targetType: 'individual', learnerIds: [lan.publicId], reviewerId: mentor.publicId });
  assert.equal(single.learnerCount, 1);
  assert.equal((await s.get(minh, `${base}/mine`)).length, 0);
  await start(minh, single.id, 404);
  const attempt = await start(lan, single.id);
  await submit(lan, attempt.id);
  errorOf('ATTEMPT_WAITING_REVIEW')(await start(lan, single.id, 409));
  const work = await s.get(mentor, `${base}/reviews/${attempt.id}`);
  const redo = (body, status = 200) => s.put(mentor, `${base}/reviews/${attempt.id}`, { revision: work.revision, decision: 'redo', items: [], ...body }, { status });
  errorOf('FEEDBACK_REQUIRED')(await redo({}, 422));
  assert.equal((await redo({ feedback: 'Say more' })).status, 'redo_requested');
  const again = await start(lan, single.id);
  assert.equal(again.attemptNo, 2, 'a redo gives one more attempt');
  await submit(lan, again.id);
  await s.db.withTransaction((tx) => tx.execute("UPDATE membership_roles mr JOIN org_memberships om ON om.id = mr.org_membership_id JOIN users u ON u.id = om.user_id SET mr.status = 'revoked', mr.revoked_at = UTC_TIMESTAMP(3) WHERE u.public_id = ? AND mr.role_code = 'mentor'", [mentor.publicId]));
  await s.get(mentor, `${base}/reviews/${again.id}`, { status: [403, 404] });

  // Choices only: returned at once, best attempt counts, answers stay hidden while others may still take it.
  const quick = await s.publish(teacher, { items: [items[0]], timeLimitMinutes: 5 }, 'Quick');
  const quickWork = await s.assign(teacher, quick.id, { maxAttempts: 2 });
  const one = await start(lan, quickWork.id);
  assert.ok(new Date(one.deadlineAt) - new Date(one.startedAt) === 300_000);
  await s.put(lan, `${base}/attempts/${one.id}/answers/q1`, { answer: 'a' });
  const done = await submit(lan, one.id);
  assert.deepEqual([done.status, done.scorePct, done.passed, done.answersShown], ['returned', 100, true, false]);
  const two = await start(lan, quickWork.id);
  // Time runs out: nothing more is saved, and the attempt is handed in by itself.
  await s.db.withTransaction((tx) => tx.execute('UPDATE assessment_attempts SET started_at = started_at - INTERVAL 10 MINUTE, deadline_at = deadline_at - INTERVAL 10 MINUTE WHERE public_id = ?', [two.id]));
  errorOf('ATTEMPT_TIME_UP')(await s.put(lan, `${base}/attempts/${two.id}/answers/q1`, { answer: 'a' }, { status: 409 }));
  const expired = await s.get(lan, `${base}/attempts/${two.id}`);
  assert.deepEqual([expired.status, expired.scorePct], ['returned', 0]);
  errorOf('NO_ATTEMPTS_LEFT')(await start(lan, quickWork.id, 409));
  const [row] = (await s.get(lan, `${base}/mine`)).filter((entry) => entry.id === quickWork.id);
  assert.deepEqual([row.bestPct, row.passed, row.attemptCount], [100, true, 2]);

  // Past the due date.
  const late = await s.assign(teacher, quick.id, {});
  await s.db.withTransaction((tx) => tx.execute('UPDATE assessment_assignments SET opens_at = opens_at - INTERVAL 3 DAY, due_at = due_at - INTERVAL 2 DAY WHERE public_id = ?', [late.id]));
  errorOf('ASSIGNMENT_PAST_DUE')(await start(minh, late.id, 409));
  await s.patch(teacher, `${base}/assignments/${late.id}`, { allowLate: true });
  const lateWork = await start(minh, late.id);
  assert.equal((await submit(minh, lateWork.id)).isLate, true);
});

test('one organization never reaches the library, work or files of another', integrationOptions, async (t) => {
  // No virus scanner in tests: a PDF reaches other people only when unscanned files are accepted.
  const s = await setUp(t, { learners: ['lan'], env: { FILE_SCAN_MODE: 'accept_unscanned' } });
  const other = await s.join('otherteacher');
  const otherAdmin = await s.join('otheradmin');
  const pupil = await s.join('pupil');
  const room = await s.openClass({ admin: s.admin, orgAdmin: otherAdmin, teacher: other, learners: [pupil], name: 'Other' });
  const foreign = `/orgs/${room.orgId}/assessments`;
  const file = await s.publish(s.teacher, { items: [{ id: 'f1', type: 'file', prompt: 'Upload', points: 4 }] });
  await s.get(other, `${foreign}/library/${file.id}`, { status: 404 });
  await s.post(other, `${foreign}/library/${file.id}/copy`, {}, { status: 404 });
  await s.post(other, `${foreign}/assignments`, { assessmentId: file.id, targetType: 'cohort', cohortId: room.cohortId }, { status: 404 });
  await s.get(other, `${s.base}/library`, { status: 404 });

  const work = await s.assign(s.teacher, file.id);
  await s.get(pupil, `${foreign}/mine/${work.id}`, { status: 404 });
  const attempt = await s.post(s.lan, `${s.base}/mine/${work.id}/start`);
  const upload = async (who, status) => {
    const form = new FormData();
    form.append('file', new Blob([Buffer.from(`%PDF-1.4\n${'1 0 obj<<>>endobj\n'.repeat(10)}trailer<<>>\n%%EOF\n`)], { type: 'application/pdf' }), 'work.pdf');
    return s.post(who, `${s.base}/attempts/${attempt.id}/files`, form, status ? { status } : {});
  };
  await upload(pupil, 404);
  const stored = await upload(s.lan);
  await s.put(s.lan, `${s.base}/attempts/${attempt.id}/answers/f1`, { answer: { fileId: stored.fileId } });
  const open = async (who) => (await s.call(who, 'GET', `/files/${stored.fileId}`, undefined, { raw: true })).status;
  assert.equal(await open(s.teacher), 404, 'work in progress is private');
  await s.post(s.lan, `${s.base}/attempts/${attempt.id}/submit`);
  assert.deepEqual([await open(s.lan), await open(other), await open(s.orgadmin), await open(s.stranger)], [200, 404, 404, 404]);
  assert.equal(await open(s.teacher), 200);

  // LearnLoop's own templates: written by a Platform Admin only, copied by anyone who writes assessments.
  await s.post(s.teacher, '/platform-admin/assessments/library', { title: 'No' }, { status: 403 });
  const template = await s.post(s.admin, '/platform-admin/assessments/library', { title: `Template ${s.run}` });
  await s.post(other, `${foreign}/library/${template.id}/copy`, {}, { status: 404 });
  const draft = await s.put(s.admin, `/platform-admin/assessments/library/${template.id}/draft`, { title: `Template ${s.run}`, skillCode: null, revision: template.revision, content: content() });
  await s.post(s.admin, `/platform-admin/assessments/library/${template.id}/publish`, { revision: draft.revision });
  const copy = await s.post(other, `${foreign}/library/${template.id}/copy`);
  assert.deepEqual([copy.status, copy.content.items.length], ['draft', 3]);
  assert.equal((await s.get(other, `${foreign}/templates?q=${s.run}`)).length, 1);

  // Work older than its retention period loses its words when an operator says so; newer work does not.
  const left24 = async () => (await s.db.withConnection((tx) => tx.execute('SELECT t.redacted_at AS redactedAt, t.points, t.feedback_text AS feedback FROM assessment_attempts t WHERE t.public_id = ?', [attempt.id])))[0][0];
  const retain = () => applyRetention({ dbGateway: s.db, auditWriter: createAuditWriter(), operatorRef: 'QA_TEST_ operator' });
  await retain();
  const points = (await left24()).points;
  assert.equal((await left24()).redactedAt, null);
  await s.db.withTransaction((tx) => tx.execute('UPDATE assessment_attempts SET started_at = DATE_SUB(started_at, INTERVAL 25 MONTH), submitted_at = DATE_SUB(submitted_at, INTERVAL 25 MONTH), returned_at = DATE_SUB(returned_at, INTERVAL 25 MONTH) WHERE public_id = ?', [attempt.id]));
  await retain();
  const erased = await left24();
  assert.deepEqual([erased.redactedAt === null, erased.points, erased.feedback], [false, points, null]);

  // Closing the account takes the words and files; the score stays without a name.
  await s.post(s.lan, '/users/me/delete-request', { confirmation: true, currentPassword: s.PASSWORD });
  const [[left]] = await s.db.withConnection((tx) => tx.execute('SELECT s.answer, s.stored_file_id AS fileId, t.status, t.redacted_at AS redactedAt FROM assessment_answers s JOIN assessment_attempts t ON t.id = s.attempt_id WHERE t.public_id = ?', [attempt.id]));
  assert.deepEqual([left.answer, left.fileId, left.status, left.redactedAt === null], [null, null, 'returned', false]);
  assert.equal(await open(s.teacher), 404);
});

test('shared questions and rubrics are kept in order, and only their authors change them', integrationOptions, async (t) => {
  const s = await setUp(t, { learners: ['lan'] });
  const { skillCode } = s;
  const second = await s.join('second');
  await s.post(s.orgadmin, `/orgs/${s.orgId}/members`, { email: second.email, roles: ['instructor'], reason: 'Teaches' });
  const body = { type: 'single', prompt: `Which clause ${randomUUID()}`, options, correct: ['a'], skillCode };
  const question = await s.post(s.teacher, `${s.base}/questions`, body);
  errorOf('QUESTION_INCOMPLETE')(await s.post(s.teacher, `${s.base}/questions`, { ...body, correct: [] }, { status: 422 }));
  assert.equal((await s.get(second, `${s.base}/questions`))[0].canEdit, false);
  errorOf('AUTHOR_ONLY')(await s.put(second, `${s.base}/questions/${question.id}`, { ...body, revision: 1 }, { status: 403 }));
  const changed = await s.put(s.orgadmin, `${s.base}/questions/${question.id}`, { ...body, prompt: 'Better', revision: question.revision });
  assert.equal(changed.revision, 2);
  await s.patch(s.teacher, `${s.base}/questions/${question.id}/status`, { status: 'archived', revision: 2 });
  assert.equal((await s.get(second, `${s.base}/questions?status=active`)).length, 0);
  const made = await s.post(s.teacher, `${s.base}/rubrics`, rubric);
  assert.equal(made.totalPoints, 6);
  errorOf('RUBRIC_INCOMPLETE')(await s.post(s.teacher, `${s.base}/rubrics`, { title: 'Empty', criteria: [] }, { status: 422 }));
  // Reminders go once, only to learners who have not handed anything in.
  const work = await s.assign(s.teacher, (await s.publish(s.teacher)).id, { dueAt: new Date(Date.now() + 3_600_000).toISOString() });
  const { createAssignmentService } = await import('../../src/modules/assessment/assignment.service.js');
  const { createAssignmentRepository } = await import('../../src/modules/assessment/assignment.repository.js');
  const { createNotificationWriter } = await import('../../src/modules/notifications/notification.writer.js');
  const reminders = createAssignmentService({ dbGateway: s.db, repository: createAssignmentRepository(), notifications: createNotificationWriter() });
  await reminders.remindDueSoon({ limit: 100 });
  await reminders.remindDueSoon({ limit: 100 });
  const notices = (await s.get(s.lan, '/me/notifications')).filter((notice) => notice.event === 'ASSESSMENT_DUE_SOON' && notice.params.assignmentId === work.id);
  assert.equal(notices.length, 1);
});
