import { parseListQuery, runListQuery } from '../../shared/list-query.js';

const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const flag = (value) => Number(value) === 1;

const ASSIGNMENT = `aa.id, aa.public_id AS publicId, aa.organization_id AS organizationId, aa.assessment_version_id AS versionId, aa.target_type AS targetType, aa.cohort_id AS cohortId,
  aa.reviewer_user_id AS reviewerUserId, aa.opens_at AS opensAt, aa.due_at AS dueAt, aa.allow_late AS allowLate, aa.max_attempts AS maxAttempts, aa.note_text AS note, aa.status, aa.closed_at AS closedAt,
  aa.created_by_user_id AS createdBy, aa.created_at AS createdAt, v.title, v.version_no AS versionNo, v.skill_code AS skillCode, v.total_points AS totalPoints, v.needs_reviewer AS needsReviewer, a.public_id AS assessmentPublicId`;
const ASSIGNMENT_FROM = 'assessment_assignments aa JOIN assessment_versions v ON v.id = aa.assessment_version_id JOIN assessments a ON a.id = v.assessment_id';

const ACTIVE_LEARNER = `EXISTS (SELECT 1 FROM org_memberships om JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code = 'learner'
  WHERE om.organization_id = aa.organization_id AND om.user_id = u.id AND om.status = 'active')`;
/** Who an assignment is for, read live: joining or leaving the class changes it at once. Needs aliases aa and u. */
const IS_TARGET = `(${ACTIVE_LEARNER} AND (
  (aa.target_type = 'cohort' AND EXISTS (SELECT 1 FROM cohort_memberships cm WHERE cm.cohort_id = aa.cohort_id AND cm.user_id = u.id AND cm.status = 'active'))
  OR (aa.target_type = 'individual' AND EXISTS (SELECT 1 FROM assessment_assignment_people ap WHERE ap.assignment_id = aa.id AND ap.user_id = u.id))
  OR aa.target_type = 'organization'))`;
/** Who grades: the instructors of the class, and the person named on the assignment. Two placeholders: user, user. */
const MAY_REVIEW = `(aa.reviewer_user_id = ? OR (aa.cohort_id IS NOT NULL AND EXISTS (SELECT 1 FROM instructor_assignments ia
  WHERE ia.cohort_id = aa.cohort_id AND ia.organization_id = aa.organization_id AND ia.user_id = ? AND ia.role_scope = 'instructor' AND ia.status = 'active')))`;

/** Starts from the members of the organization, so that the size of the whole platform does not matter. */
const MEMBERS = "assessment_assignments aa JOIN org_memberships m ON m.organization_id = aa.organization_id AND m.status = 'active' JOIN users u ON u.id = m.user_id AND u.status = 'active'";

const STAFF_LIST = { search: ['title', 'cohortName'], sorts: { createdAt: 'createdAt', dueAt: 'dueAt', title: 'title' }, filters: { status: 'status' }, defaultSort: 'createdAt', defaultOrder: 'desc', tiebreak: 'id' };
const QUEUE_LIST = { search: ['title', 'learnerName'], sorts: { submittedAt: 'submittedAt', title: 'title' }, filters: { assignment: 'assignmentId' }, defaultSort: 'submittedAt', defaultOrder: 'asc', tiebreak: 'id' };
const listed = (query, spec) => parseListQuery(query, spec) ?? parseListQuery({ limit: '20' }, spec);

export const toAssignmentRow = (row) => row && ({ ...row, allowLate: flag(row.allowLate), needsReviewer: flag(row.needsReviewer), maxAttempts: Number(row.maxAttempts), totalPoints: Number(row.totalPoints), ...(row.content ? { content: json(row.content) } : {}) });

export function createAssignmentRepository() {
  return Object.freeze({
    async insertAssignment(tx, row) {
      const [result] = await tx.execute(
        `INSERT INTO assessment_assignments (public_id, organization_id, assessment_version_id, target_type, cohort_id, reviewer_user_id, opens_at, due_at, allow_late, max_attempts, note_text, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.publicId, row.organizationId, row.versionId, row.targetType, row.cohortId, row.reviewerUserId, row.opensAt, row.dueAt, row.allowLate ? 1 : 0, row.maxAttempts, row.note, row.userId],
      );
      return result.insertId;
    },
    async insertPeople(tx, assignmentId, userIds) {
      for (let at = 0; at < userIds.length; at += 100) {
        const part = userIds.slice(at, at + 100);
        await tx.execute(`INSERT INTO assessment_assignment_people (assignment_id, user_id) VALUES ${part.map(() => '(?, ?)').join(', ')}`, part.flatMap((userId) => [assignmentId, userId]));
      }
    },
    async updateAssignment(tx, id, row) {
      await tx.execute('UPDATE assessment_assignments SET due_at = ?, allow_late = ?, max_attempts = ?, reviewer_user_id = ?, note_text = ?, reminded_at = IF(due_at <=> ?, reminded_at, NULL), updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.dueAt, row.allowLate ? 1 : 0, row.maxAttempts, row.reviewerUserId, row.note, row.dueAt, id]);
    },
    async closeAssignment(tx, id) {
      await tx.execute("UPDATE assessment_assignments SET status = 'closed', closed_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'open'", [id]);
    },
    async findAssignment(tx, organizationId, publicId, { lock = false, content = false } = {}) {
      const [rows] = await tx.execute(`SELECT ${ASSIGNMENT}${content ? ', v.content' : ''} FROM ${ASSIGNMENT_FROM} WHERE aa.public_id = ? AND aa.organization_id = ? LIMIT 1${lock ? ' FOR UPDATE OF aa' : ''}`, [publicId, organizationId]);
      return toAssignmentRow(rows[0] ?? null);
    },

    async findCohort(tx, organizationId, cohortId) {
      const [rows] = await tx.execute('SELECT id, name, status FROM cohorts WHERE id = ? AND organization_id = ? LIMIT 1', [cohortId, organizationId]);
      return rows[0] ?? null;
    },
    async teachesCohort(tx, organizationId, cohortId, userId) {
      const [rows] = await tx.execute("SELECT 1 FROM instructor_assignments WHERE cohort_id = ? AND organization_id = ? AND user_id = ? AND role_scope = 'instructor' AND status = 'active' LIMIT 1", [cohortId, organizationId, userId]);
      return rows.length > 0;
    },
    /** People of the organization by public id who hold one of the roles; `cohortId` also asks for class membership. */
    async findMembers(tx, organizationId, publicIds, roles, cohortId = null) {
      if (publicIds.length === 0) return [];
      const [rows] = await tx.execute(
        `SELECT DISTINCT u.id, u.public_id AS publicId FROM users u JOIN org_memberships om ON om.user_id = u.id AND om.organization_id = ? AND om.status = 'active'
           JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code IN (${roles.map(() => '?').join(', ')})
           ${cohortId ? "JOIN cohort_memberships cm ON cm.user_id = u.id AND cm.cohort_id = ? AND cm.status = 'active'" : ''}
          WHERE u.status = 'active' AND u.public_id IN (${publicIds.map(() => '?').join(', ')})`,
        [organizationId, ...roles, ...(cohortId ? [cohortId] : []), ...publicIds],
      );
      return rows;
    },
    /** Classes, learners and possible reviewers, for the form that assigns work. */
    async assigningChoices(tx, organizationId, { teacherId = null }) {
      const [cohorts] = await tx.execute(
        `SELECT c.id, c.name, c.term_label AS termLabel, (SELECT COUNT(*) FROM cohort_memberships cm WHERE cm.cohort_id = c.id AND cm.status = 'active') AS learnerCount
           FROM cohorts c WHERE c.organization_id = ? AND c.status IN ('planned', 'active')
           ${teacherId ? "AND EXISTS (SELECT 1 FROM instructor_assignments ia WHERE ia.cohort_id = c.id AND ia.user_id = ? AND ia.role_scope = 'instructor' AND ia.status = 'active')" : ''}
          ORDER BY c.name, c.id LIMIT 200`, [organizationId, ...(teacherId ? [teacherId] : [])]);
      const [reviewers] = await tx.execute(
        `SELECT DISTINCT u.public_id AS publicId, u.display_name AS displayName FROM users u JOIN org_memberships om ON om.user_id = u.id AND om.organization_id = ? AND om.status = 'active'
           JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code IN ('instructor', 'mentor') WHERE u.status = 'active' ORDER BY u.display_name, u.public_id LIMIT 200`, [organizationId]);
      return { cohorts, reviewers };
    },
    async learnersOfCohort(tx, cohortId) {
      const [rows] = await tx.execute("SELECT u.public_id AS publicId, u.display_name AS displayName FROM cohort_memberships cm JOIN users u ON u.id = cm.user_id AND u.status = 'active' WHERE cm.cohort_id = ? AND cm.status = 'active' ORDER BY u.display_name, u.public_id LIMIT 500", [cohortId]);
      return rows;
    },
    async targetUserIds(tx, assignmentId) {
      const [rows] = await tx.execute(`SELECT DISTINCT u.id FROM ${MEMBERS} WHERE aa.id = ? AND ${IS_TARGET}`, [assignmentId]);
      return rows.map((row) => String(row.id));
    },
    async isTarget(tx, assignmentId, userId) {
      const [rows] = await tx.execute(`SELECT 1 FROM assessment_assignments aa JOIN users u ON u.id = ? WHERE aa.id = ? AND ${IS_TARGET} LIMIT 1`, [userId, assignmentId]);
      return rows.length > 0;
    },
    async mayReview(tx, assignmentId, userId) {
      const [rows] = await tx.execute(`SELECT 1 FROM assessment_assignments aa WHERE aa.id = ? AND ${MAY_REVIEW} LIMIT 1`, [assignmentId, userId, userId]);
      return rows.length > 0;
    },
    async findReviewer(tx, assignment) {
      const [rows] = await tx.execute(
        `SELECT u.public_id AS publicId, u.display_name AS displayName, EXISTS (SELECT 1 FROM org_memberships om JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code IN ('instructor', 'mentor')
           WHERE om.organization_id = ? AND om.user_id = u.id AND om.status = 'active') AS stillAvailable FROM users u WHERE u.id = ?`, [assignment.organizationId, assignment.reviewerUserId]);
      return rows[0] ? { ...rows[0], stillAvailable: flag(rows[0].stillAvailable) } : null;
    },
    async reviewerIds(tx, assignment) {
      const [rows] = await tx.execute("SELECT user_id AS userId FROM instructor_assignments WHERE cohort_id <=> ? AND organization_id = ? AND role_scope = 'instructor' AND status = 'active'", [assignment.cohortId, assignment.organizationId]);
      return [...new Set([...rows.map((row) => String(row.userId)), ...(assignment.reviewerUserId ? [String(assignment.reviewerUserId)] : [])])];
    },

    /** Assignments a member of staff may see: all of them for an Org Admin, otherwise what they grade or created. */
    listForStaff(tx, { organizationId, userId, isOrgAdmin, query }) {
      const sql = `SELECT ${ASSIGNMENT}, c.name AS cohortName,
          (SELECT COUNT(*) FROM assessment_attempts t WHERE t.assignment_id = aa.id AND t.status = 'submitted') AS waitingCount, ${isOrgAdmin ? '0' : '1'} AS showWaiting
        FROM ${ASSIGNMENT_FROM} LEFT JOIN cohorts c ON c.id = aa.cohort_id WHERE aa.organization_id = ?${isOrgAdmin ? '' : ` AND ${MAY_REVIEW}`}`;
      return runListQuery(tx, sql, [organizationId, ...(isOrgAdmin ? [] : [userId, userId])], listed(query, STAFF_LIST));
    },
    async progressOf(tx, assignmentId) {
      const [rows] = await tx.execute(
        `SELECT u.public_id AS learnerId, u.display_name AS learnerName, t.public_id AS attemptId, t.attempt_no AS attemptNo, t.status, t.submitted_at AS submittedAt, t.is_late AS isLate, t.score_pct AS scorePct, t.passed, t.returned_at AS returnedAt
           FROM assessment_assignments aa JOIN org_memberships m ON m.organization_id = aa.organization_id JOIN users u ON u.id = m.user_id AND u.status <> 'disabled_pseudonymized' AND (${IS_TARGET} OR EXISTS (SELECT 1 FROM assessment_attempts x WHERE x.assignment_id = aa.id AND x.learner_user_id = u.id))
           LEFT JOIN assessment_attempts t ON t.assignment_id = aa.id AND t.learner_user_id = u.id
             AND t.attempt_no = (SELECT MAX(l.attempt_no) FROM assessment_attempts l WHERE l.assignment_id = aa.id AND l.learner_user_id = u.id)
          WHERE aa.id = ? ORDER BY u.display_name, u.id LIMIT 1000`, [assignmentId]);
      return rows;
    },
    /** One result per learner: the best returned attempt. */
    async resultsOf(tx, assignmentId) {
      const [[row]] = await tx.execute(
        `SELECT COUNT(*) AS learners, AVG(best.scorePct) AS averagePct, SUM(best.passed) AS passed FROM (
           SELECT learner_user_id, MAX(score_pct) AS scorePct, MAX(passed) AS passed FROM assessment_attempts WHERE assignment_id = ? AND status = 'returned' GROUP BY learner_user_id) AS best`, [assignmentId]);
      const [[open]] = await tx.execute("SELECT COUNT(*) AS waiting FROM assessment_attempts WHERE assignment_id = ? AND status IN ('submitted', 'in_progress')", [assignmentId]);
      return { learners: Number(row.learners), averagePct: row.averagePct === null ? null : Number(row.averagePct), passed: Number(row.passed ?? 0), waiting: Number(open.waiting) };
    },
    async itemResults(tx, assignmentId) {
      const [rows] = await tx.execute("SELECT s.item_ref AS itemId, COUNT(*) AS answers, AVG(s.points) AS averagePoints FROM assessment_answers s JOIN assessment_attempts t ON t.id = s.attempt_id AND t.status = 'returned' WHERE t.assignment_id = ? GROUP BY s.item_ref", [assignmentId]);
      return rows;
    },

    async listForLearner(tx, organizationId, userId) {
      const [rows] = await tx.execute(
        `SELECT ${ASSIGNMENT}, c.name AS cohortName, u.display_name AS learnerName,
            (SELECT COUNT(*) FROM assessment_attempts t WHERE t.assignment_id = aa.id AND t.learner_user_id = u.id) AS attemptCount,
            (SELECT MAX(t.score_pct) FROM assessment_attempts t WHERE t.assignment_id = aa.id AND t.learner_user_id = u.id AND t.status = 'returned') AS bestPct,
            (SELECT MAX(t.passed) FROM assessment_attempts t WHERE t.assignment_id = aa.id AND t.learner_user_id = u.id AND t.status = 'returned') AS passed,
            last.public_id AS lastAttemptId, last.status AS lastStatus
           FROM ${ASSIGNMENT_FROM} JOIN users u ON u.id = ? LEFT JOIN cohorts c ON c.id = aa.cohort_id
           LEFT JOIN assessment_attempts last ON last.assignment_id = aa.id AND last.learner_user_id = u.id
             AND last.attempt_no = (SELECT MAX(l.attempt_no) FROM assessment_attempts l WHERE l.assignment_id = aa.id AND l.learner_user_id = u.id)
          WHERE aa.organization_id = ? AND (${IS_TARGET} OR last.id IS NOT NULL)
          ORDER BY (aa.status = 'open') DESC, COALESCE(aa.due_at, '9999-12-31') ASC, aa.id DESC LIMIT 200`, [userId, organizationId]);
      return rows.map(toAssignmentRow);
    },

    listQueue(tx, { organizationId, userId, query }) {
      const sql = `SELECT t.id, t.public_id AS attemptId, t.attempt_no AS attemptNo, t.submitted_at AS submittedAt, t.is_late AS isLate, u.display_name AS learnerName, aa.public_id AS assignmentId, v.title, c.name AS cohortName
        FROM assessment_attempts t JOIN ${ASSIGNMENT_FROM.replace('assessment_assignments aa', 'assessment_assignments aa ON aa.id = t.assignment_id')} JOIN users u ON u.id = t.learner_user_id LEFT JOIN cohorts c ON c.id = aa.cohort_id
        WHERE aa.organization_id = ? AND t.status = 'submitted' AND t.learner_user_id <> ? AND ${MAY_REVIEW}`;
      return runListQuery(tx, sql, [organizationId, userId, userId, userId], listed(query, QUEUE_LIST));
    },

    /** Work due within a day whose learners have not handed anything in. One reminder per due date. */
    async lockDueSoon(tx, limit) {
      const [rows] = await tx.execute(`SELECT ${ASSIGNMENT} FROM ${ASSIGNMENT_FROM} JOIN organizations o ON o.id = aa.organization_id AND o.status = 'approved' WHERE aa.status = 'open' AND aa.reminded_at IS NULL AND aa.opens_at <= UTC_TIMESTAMP(3) AND aa.due_at BETWEEN UTC_TIMESTAMP(3) AND UTC_TIMESTAMP(3) + INTERVAL 1 DAY ORDER BY aa.id LIMIT ? FOR UPDATE OF aa SKIP LOCKED`, [String(limit)]);
      return rows.map(toAssignmentRow);
    },
    async learnersWithoutWork(tx, assignmentId) {
      const [rows] = await tx.execute(`SELECT DISTINCT u.id FROM ${MEMBERS} WHERE aa.id = ? AND ${IS_TARGET} AND NOT EXISTS (SELECT 1 FROM assessment_attempts t WHERE t.assignment_id = aa.id AND t.learner_user_id = u.id AND t.status <> 'in_progress')`, [assignmentId]);
      return rows.map((row) => String(row.id));
    },
    async markReminded(tx, id) {
      await tx.execute('UPDATE assessment_assignments SET reminded_at = UTC_TIMESTAMP(3) WHERE id = ?', [id]);
    },
  });
}
