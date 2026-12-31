const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const flag = (value) => (value === null || value === undefined ? null : Number(value) === 1);
const number = (value) => (value === null || value === undefined ? null : Number(value));

const ATTEMPT = `t.id, t.public_id AS publicId, t.assignment_id AS assignmentId, t.learner_user_id AS learnerUserId, t.attempt_no AS attemptNo, t.status, t.started_at AS startedAt, t.deadline_at AS deadlineAt,
  t.submitted_at AS submittedAt, t.is_late AS isLate, t.points, t.score_pct AS scorePct, t.passed, t.feedback_text AS feedback, t.reviewer_user_id AS reviewerUserId, t.returned_at AS returnedAt, t.revision, t.redacted_at AS redactedAt,
  aa.public_id AS assignmentPublicId, u.display_name AS learnerName, (SELECT r.display_name FROM users r WHERE r.id = t.reviewer_user_id) AS reviewerName`;
const toAttempt = (row) => row && ({ ...row, attemptNo: Number(row.attemptNo), isLate: flag(row.isLate), passed: flag(row.passed), points: number(row.points), scorePct: number(row.scorePct), revision: Number(row.revision) });

export function createAttemptRepository() {
  const select = async (tx, where, params, { lock = false, tail = 'LIMIT 1' } = {}) => {
    const [rows] = await tx.execute(`SELECT ${ATTEMPT} FROM assessment_attempts t JOIN assessment_assignments aa ON aa.id = t.assignment_id JOIN users u ON u.id = t.learner_user_id WHERE ${where} ${tail}${lock ? ' FOR UPDATE OF t' : ''}`, params);
    return rows.map(toAttempt);
  };
  return Object.freeze({
    find: async (tx, organizationId, publicId, options) => (await select(tx, 't.public_id = ? AND aa.organization_id = ?', [publicId, organizationId], options))[0] ?? null,
    ofLearner: (tx, assignmentId, userId, options = {}) => select(tx, 't.assignment_id = ? AND t.learner_user_id = ?', [assignmentId, userId], { ...options, tail: 'ORDER BY t.attempt_no DESC LIMIT 20' }),
    expired: (tx, limit) => select(tx, "t.status = 'in_progress' AND t.deadline_at IS NOT NULL AND t.deadline_at < UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE", [], { tail: `ORDER BY t.id LIMIT ${Number(limit)}` }),
    async insert(tx, row) {
      await tx.execute("INSERT INTO assessment_attempts (public_id, assignment_id, learner_user_id, attempt_no, status, started_at, deadline_at) VALUES (?, ?, ?, ?, 'in_progress', ?, ?)", [row.publicId, row.assignmentId, row.userId, row.attemptNo, row.startedAt, row.deadlineAt]);
    },
    async answers(tx, attemptId) {
      const [rows] = await tx.execute(
        `SELECT s.id, s.item_ref AS itemId, CAST(s.answer AS CHAR) AS answer, s.points, s.scored_by AS scoredBy, s.rubric_scores AS rubricScores, s.comment_text AS comment, s.stored_file_id AS storedFileId,
            f.public_id AS fileId, f.original_name AS fileName, f.media_type AS fileType, f.byte_size AS fileSize, f.scan_status AS scanStatus
           FROM assessment_answers s LEFT JOIN stored_files f ON f.id = s.stored_file_id AND f.deleted_at IS NULL WHERE s.attempt_id = ?`, [attemptId]);
      return new Map(rows.map((row) => [row.itemId, {
        ...row, answer: row.answer === null ? null : JSON.parse(row.answer), points: number(row.points), rubricScores: row.rubricScores === null ? null : json(row.rubricScores),
        file: row.fileId ? { fileId: row.fileId, name: row.fileName, mediaType: row.fileType, byteSize: Number(row.fileSize), scanStatus: row.scanStatus } : null,
      }]));
    },
    async saveAnswer(tx, { attemptId, itemId, answer, storedFileId = null }) {
      await tx.execute(
        `INSERT INTO assessment_answers (attempt_id, item_ref, answer, stored_file_id) VALUES (?, ?, ?, ?) AS sent
         ON DUPLICATE KEY UPDATE answer = sent.answer, stored_file_id = sent.stored_file_id, updated_at = UTC_TIMESTAMP(3)`,
        [attemptId, itemId, answer === null ? null : JSON.stringify(answer), storedFileId],
      );
    },
    async saveScore(tx, { attemptId, itemId, points, scoredBy, rubricScores = null, comment = null }) {
      await tx.execute(
        `INSERT INTO assessment_answers (attempt_id, item_ref, points, scored_by, rubric_scores, comment_text) VALUES (?, ?, ?, ?, ?, ?) AS sent
         ON DUPLICATE KEY UPDATE points = sent.points, scored_by = sent.scored_by, rubric_scores = sent.rubric_scores, comment_text = sent.comment_text, updated_at = UTC_TIMESTAMP(3)`,
        [attemptId, itemId, points, points === null ? null : scoredBy, rubricScores ? JSON.stringify(rubricScores) : null, comment],
      );
    },
    async markSubmitted(tx, id, { submittedAt, isLate }) {
      await tx.execute("UPDATE assessment_attempts SET status = 'submitted', submitted_at = ?, is_late = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND status = 'in_progress'", [submittedAt, isLate ? 1 : 0, id]);
    },
    async saveFeedback(tx, id, feedback) {
      await tx.execute('UPDATE assessment_attempts SET feedback_text = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [feedback, id]);
    },
    async markReturned(tx, id, { status, reviewerUserId, feedback, points, scorePct, passed }) {
      await tx.execute('UPDATE assessment_attempts SET status = ?, reviewer_user_id = ?, feedback_text = ?, points = ?, score_pct = ?, passed = ?, returned_at = UTC_TIMESTAMP(3), revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [status, reviewerUserId, feedback, points, scorePct, passed === null ? null : passed ? 1 : 0, id]);
    },
    async answerFileAssignment(tx, storedFileId) {
      const [rows] = await tx.execute("SELECT aa.id AS assignmentId, aa.organization_id AS organizationId, o.public_id AS organizationPublicId, t.learner_user_id AS learnerUserId, t.status FROM assessment_answers s JOIN assessment_attempts t ON t.id = s.attempt_id JOIN assessment_assignments aa ON aa.id = t.assignment_id JOIN organizations o ON o.id = aa.organization_id WHERE s.stored_file_id = ? LIMIT 1", [storedFileId]);
      return rows[0] ?? null;
    },
  });
}
