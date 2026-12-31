import { parseListQuery, runListQuery } from '../../shared/list-query.js';

const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const owned = (organizationId) => (organizationId === null ? ['organization_id IS NULL', []] : ['organization_id = ?', [organizationId]]);
const AUTHOR = '(SELECT u.display_name FROM users u WHERE u.id = item.created_by_user_id)';

const LISTS = Object.freeze({
  questions: { search: ['promptText', 'skillCode'], sorts: { updatedAt: 'updatedAt', prompt: 'promptText' }, filters: { type: 'questionType', skill: 'skillCode', status: 'status' }, defaultSort: 'updatedAt', defaultOrder: 'desc', tiebreak: 'id' },
  rubrics: { search: ['title'], sorts: { updatedAt: 'updatedAt', title: 'title' }, filters: { status: 'status' }, defaultSort: 'updatedAt', defaultOrder: 'desc', tiebreak: 'id' },
  assessments: { search: ['title', 'skillCode'], sorts: { updatedAt: 'updatedAt', title: 'title' }, filters: { status: 'status', skill: 'skillCode' }, defaultSort: 'updatedAt', defaultOrder: 'desc', tiebreak: 'id' },
});

/** Questions, rubrics and assessments of one organization, or of the platform when organizationId is null. */
export function createLibraryRepository() {
  async function list(tx, name, sql, params, query) {
    const spec = LISTS[name];
    return runListQuery(tx, sql, params, parseListQuery(query, spec) ?? parseListQuery({ limit: '20' }, spec));
  }

  return Object.freeze({
    async skillExists(tx, code) {
      const [rows] = await tx.execute("SELECT 1 FROM canonical_skills WHERE code = ? AND status = 'active' LIMIT 1", [code]);
      return rows.length > 0;
    },

    listQuestions(tx, organizationId, query) {
      const [where, params] = owned(organizationId);
      return list(tx, 'questions', `SELECT item.id, item.public_id AS publicId, item.question_type AS questionType, item.prompt_text AS promptText, item.skill_code AS skillCode, item.status, item.revision, item.created_by_user_id AS createdBy, ${AUTHOR} AS authorName, item.updated_at AS updatedAt FROM assessment_questions item WHERE item.${where}`, params, query);
    },
    listRubrics(tx, organizationId, query) {
      const [where, params] = owned(organizationId);
      return list(tx, 'rubrics', `SELECT item.id, item.public_id AS publicId, item.title, item.status, item.revision, item.created_by_user_id AS createdBy, ${AUTHOR} AS authorName, item.updated_at AS updatedAt FROM assessment_rubrics item WHERE item.${where}`, params, query);
    },
    listAssessments(tx, organizationId, query, { publishedOnly = false } = {}) {
      const [where, params] = owned(organizationId);
      return list(tx, 'assessments', `SELECT item.id, item.public_id AS publicId, item.title, item.skill_code AS skillCode, item.is_practice AS isPractice, item.status, item.draft_changed AS draftChanged, item.revision, item.created_by_user_id AS createdBy, ${AUTHOR} AS authorName, item.updated_at AS updatedAt,
        (SELECT MAX(v.version_no) FROM assessment_versions v WHERE v.assessment_id = item.id) AS versionNo,
        JSON_LENGTH(item.draft_content, '$.items') AS questionCount
        FROM assessments item WHERE item.${where}${publishedOnly ? " AND item.status = 'published'" : ''}`, params, query);
    },
    async contentsOf(tx, table, ids) {
      if (ids.length === 0) return new Map();
      const [rows] = await tx.execute(`SELECT id, content FROM ${table === 'rubrics' ? 'assessment_rubrics' : 'assessment_questions'} WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
      return new Map(rows.map((row) => [String(row.id), json(row.content)]));
    },

    async findQuestion(tx, organizationId, publicId) {
      const [where, params] = owned(organizationId);
      const [rows] = await tx.execute(`SELECT id, public_id AS publicId, question_type AS questionType, prompt_text AS promptText, skill_code AS skillCode, content, status, revision, created_by_user_id AS createdBy FROM assessment_questions WHERE public_id = ? AND ${where} LIMIT 1 FOR UPDATE`, [publicId, ...params]);
      return rows[0] ? { ...rows[0], content: json(rows[0].content) } : null;
    },
    async insertQuestion(tx, row) {
      await tx.execute('INSERT INTO assessment_questions (public_id, organization_id, question_type, prompt_text, skill_code, content, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)', [row.publicId, row.organizationId, row.type, row.prompt, row.skillCode, JSON.stringify(row.content), row.userId]);
    },
    async updateQuestion(tx, id, row) {
      await tx.execute('UPDATE assessment_questions SET question_type = ?, prompt_text = ?, skill_code = ?, content = ?, status = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.type, row.prompt, row.skillCode, JSON.stringify(row.content), row.status, id]);
    },

    async findRubric(tx, organizationId, publicId) {
      const [where, params] = owned(organizationId);
      const [rows] = await tx.execute(`SELECT id, public_id AS publicId, title, content, status, revision, created_by_user_id AS createdBy FROM assessment_rubrics WHERE public_id = ? AND ${where} LIMIT 1 FOR UPDATE`, [publicId, ...params]);
      return rows[0] ? { ...rows[0], content: json(rows[0].content) } : null;
    },
    async insertRubric(tx, row) {
      await tx.execute('INSERT INTO assessment_rubrics (public_id, organization_id, title, content, created_by_user_id) VALUES (?, ?, ?, ?, ?)', [row.publicId, row.organizationId, row.title, JSON.stringify(row.content), row.userId]);
    },
    async updateRubric(tx, id, row) {
      await tx.execute('UPDATE assessment_rubrics SET title = ?, content = ?, status = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.title, JSON.stringify(row.content), row.status, id]);
    },

    async findAssessment(tx, organizationId, publicId, { lock = false } = {}) {
      const [where, params] = owned(organizationId);
      const [rows] = await tx.execute(`SELECT id, public_id AS publicId, title, skill_code AS skillCode, is_practice AS isPractice, status, draft_content AS draftContent, draft_changed AS draftChanged, revision, created_by_user_id AS createdBy, updated_at AS updatedAt FROM assessments WHERE public_id = ? AND ${where} LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [publicId, ...params]);
      const row = rows[0];
      return row ? { ...row, isPractice: Number(row.isPractice) === 1, draftChanged: Number(row.draftChanged) === 1, content: json(row.draftContent) } : null;
    },
    async insertAssessment(tx, row) {
      await tx.execute('INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, draft_content, created_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)', [row.publicId, row.organizationId, row.title, row.skillCode, row.isPractice ? 1 : 0, JSON.stringify(row.content), row.userId]);
    },
    async saveDraft(tx, id, row) {
      await tx.execute('UPDATE assessments SET title = ?, skill_code = ?, is_practice = ?, draft_content = ?, draft_changed = 1, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.title, row.skillCode, row.isPractice ? 1 : 0, JSON.stringify(row.content), id]);
    },
    async setStatus(tx, id, status) {
      await tx.execute("UPDATE assessments SET status = ?, draft_changed = IF(? = 'published', 0, draft_changed), revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [status, status, id]);
    },
    async listVersions(tx, assessmentId) {
      const [rows] = await tx.execute('SELECT id, version_no AS versionNo, title, total_points AS totalPoints, needs_reviewer AS needsReviewer, published_at AS publishedAt FROM assessment_versions WHERE assessment_id = ? ORDER BY version_no DESC', [assessmentId]);
      return rows;
    },
    async insertVersion(tx, row) {
      const [[last]] = await tx.execute('SELECT COALESCE(MAX(version_no), 0) AS versionNo FROM assessment_versions WHERE assessment_id = ?', [row.assessmentId]);
      const versionNo = Number(last.versionNo) + 1;
      await tx.execute('INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer, published_by_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [row.assessmentId, versionNo, row.title, row.skillCode, JSON.stringify(row.content), row.totalPoints, row.needsReviewer ? 1 : 0, row.userId]);
      return versionNo;
    },
    async latestVersion(tx, assessmentId) {
      const [rows] = await tx.execute('SELECT id, version_no AS versionNo, title, skill_code AS skillCode, content, needs_reviewer AS needsReviewer FROM assessment_versions WHERE assessment_id = ? ORDER BY version_no DESC LIMIT 1', [assessmentId]);
      return rows[0] ? { ...rows[0], content: json(rows[0].content), needsReviewer: Number(rows[0].needsReviewer) === 1 } : null;
    },

    /** The practice quiz a learner may take for one skill: the newest version the platform has published. */
    async findPracticeVersion(tx, { skillCode = null, publicId = null }) {
      const [rows] = await tx.execute(`SELECT a.public_id AS publicId, a.status, v.version_no AS versionNo, v.title, v.skill_code AS skillCode, v.content
        FROM assessments a JOIN assessment_versions v ON v.assessment_id = a.id
        WHERE a.organization_id IS NULL AND a.is_practice = 1 AND a.status = 'published' AND ${publicId ? 'a.public_id' : 'v.skill_code'} = ?
          AND v.version_no = (SELECT MAX(l.version_no) FROM assessment_versions l WHERE l.assessment_id = a.id)
        ORDER BY v.published_at DESC, v.id DESC LIMIT 1`, [publicId ?? skillCode]);
      return rows[0] ? { ...rows[0], content: json(rows[0].content) } : null;
    },
  });
}
