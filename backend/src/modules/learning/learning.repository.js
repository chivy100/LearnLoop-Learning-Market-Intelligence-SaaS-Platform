import { parseListQuery, runListQuery } from '../../shared/list-query.js';

const json = (value) => (typeof value === 'string' ? JSON.parse(value) : value);
const COLUMNS = `m.id, m.public_id AS publicId, m.organization_id AS organizationId, m.title, m.summary_text AS summary, m.skill_code AS skillCode, m.status, m.revision,
  m.created_by_user_id AS createdBy, m.updated_at AS updatedAt`;
const LIST = { search: ['title', 'skillCode'], sorts: { updatedAt: 'updatedAt', title: 'title' }, filters: { status: 'status' }, defaultSort: 'updatedAt', defaultOrder: 'desc', tiebreak: 'id' };

/** Who may read a module, checked live: joining or leaving the class changes it at once. Needs aliases m and u. */
const IS_READER = `(EXISTS (SELECT 1 FROM org_memberships om JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code = 'learner'
    WHERE om.organization_id = m.organization_id AND om.user_id = u.id AND om.status = 'active')
  AND EXISTS (SELECT 1 FROM learning_module_audiences a WHERE a.module_id = m.id AND (a.cohort_id IS NULL
    OR EXISTS (SELECT 1 FROM cohort_memberships cm WHERE cm.cohort_id = a.cohort_id AND cm.user_id = u.id AND cm.status = 'active'))))`;

const toModule = (row) => row && ({ ...row, revision: Number(row.revision), items: json(row.items) });

export function createLearningRepository() {
  return Object.freeze({
    list(tx, organizationId, query) {
      const sql = `SELECT ${COLUMNS}, author.display_name AS authorName, JSON_LENGTH(m.items) AS itemCount, (SELECT COUNT(*) FROM learning_module_audiences a WHERE a.module_id = m.id) AS audienceCount
        FROM learning_modules m JOIN users author ON author.id = m.created_by_user_id WHERE m.organization_id = ?`;
      return runListQuery(tx, sql, [organizationId], parseListQuery(query, LIST) ?? parseListQuery({ limit: '20' }, LIST));
    },
    async find(tx, organizationId, publicId, { lock = false } = {}) {
      const [rows] = await tx.execute(
        `SELECT ${COLUMNS}, m.items, author.display_name AS authorName FROM learning_modules m JOIN users author ON author.id = m.created_by_user_id
          WHERE m.public_id = ? AND m.organization_id = ? LIMIT 1${lock ? ' FOR UPDATE OF m' : ''}`, [publicId, organizationId]);
      return toModule(rows[0] ?? null);
    },
    async insert(tx, row) {
      await tx.execute('INSERT INTO learning_modules (public_id, organization_id, title, items, created_by_user_id) VALUES (?, ?, ?, ?, ?)', [row.publicId, row.organizationId, row.title, '[]', row.userId]);
    },
    async update(tx, id, row) {
      await tx.execute('UPDATE learning_modules SET title = ?, summary_text = ?, skill_code = ?, items = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [row.title, row.summary, row.skillCode, JSON.stringify(row.items), id]);
    },
    async setStatus(tx, id, status) {
      await tx.execute('UPDATE learning_modules SET status = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [status, id]);
    },
    async skillExists(tx, code) {
      const [rows] = await tx.execute("SELECT 1 FROM canonical_skills WHERE code = ? AND status = 'active' LIMIT 1", [code]);
      return rows.length > 0;
    },

    async files(tx, moduleId) {
      const [rows] = await tx.execute(
        `SELECT f.id, f.public_id AS publicId, f.original_name AS originalName, f.media_type AS mediaType, f.byte_size AS byteSize, f.width, f.height, f.scan_status AS scanStatus
           FROM learning_module_files mf JOIN stored_files f ON f.id = mf.stored_file_id AND f.deleted_at IS NULL WHERE mf.module_id = ?`, [moduleId]);
      return rows;
    },
    async addFile(tx, moduleId, fileId) {
      await tx.execute('INSERT INTO learning_module_files (module_id, stored_file_id) VALUES (?, ?)', [moduleId, fileId]);
    },
    async removeFile(tx, moduleId, fileId) {
      await tx.execute('DELETE FROM learning_module_files WHERE module_id = ? AND stored_file_id = ?', [moduleId, fileId]);
    },
    async moduleOfFile(tx, fileId) {
      const [rows] = await tx.execute('SELECT m.id, m.status, o.public_id AS organizationPublicId FROM learning_module_files mf JOIN learning_modules m ON m.id = mf.module_id JOIN organizations o ON o.id = m.organization_id WHERE mf.stored_file_id = ? LIMIT 1', [fileId]);
      return rows[0] ?? null;
    },

    async audiences(tx, moduleId) {
      const [rows] = await tx.execute('SELECT a.cohort_id AS cohortId, c.name AS cohortName FROM learning_module_audiences a LEFT JOIN cohorts c ON c.id = a.cohort_id WHERE a.module_id = ? ORDER BY c.name, a.id', [moduleId]);
      return rows.map((row) => ({ cohortId: row.cohortId === null ? null : String(row.cohortId), cohortName: row.cohortName }));
    },
    async share(tx, { moduleId, cohortId, userId }) {
      const [result] = await tx.execute('INSERT IGNORE INTO learning_module_audiences (module_id, cohort_id, shared_by_user_id) VALUES (?, ?, ?)', [moduleId, cohortId, userId]);
      return result.affectedRows > 0;
    },
    async unshare(tx, { moduleId, cohortId }) {
      await tx.execute('DELETE FROM learning_module_audiences WHERE module_id = ? AND cohort_id <=> ?', [moduleId, cohortId]);
    },
    /** Learners of one class, or of the whole organization when `cohortId` is null. */
    async learners(tx, organizationId, cohortId) {
      const [rows] = await tx.execute(
        `SELECT DISTINCT u.id, u.public_id AS publicId, u.display_name AS displayName FROM org_memberships om JOIN membership_roles mr ON mr.org_membership_id = om.id AND mr.status = 'active' AND mr.role_code = 'learner'
           JOIN users u ON u.id = om.user_id AND u.status = 'active' ${cohortId === null ? '' : "JOIN cohort_memberships cm ON cm.user_id = u.id AND cm.status = 'active' AND cm.cohort_id = ?"}
          WHERE om.organization_id = ? AND om.status = 'active' ORDER BY u.display_name, u.public_id LIMIT 5000`, [...(cohortId === null ? [] : [cohortId]), organizationId]);
      return rows;
    },
    async isReader(tx, moduleId, userId) {
      const [rows] = await tx.execute(`SELECT 1 FROM learning_modules m JOIN users u ON u.id = ? WHERE m.id = ? AND ${IS_READER} LIMIT 1`, [userId, moduleId]);
      return rows.length > 0;
    },
    async listForLearner(tx, organizationId, userId) {
      const [rows] = await tx.execute(`SELECT ${COLUMNS}, m.items FROM learning_modules m JOIN users u ON u.id = ? WHERE m.organization_id = ? AND m.status = 'published' AND ${IS_READER} ORDER BY m.updated_at DESC, m.id DESC LIMIT 200`, [userId, organizationId]);
      return rows.map(toModule);
    },

    /** Marks as rows of { moduleId, userId, itemRef }, for one learner or for one module. */
    async marks(tx, { moduleId = null, userId = null }) {
      const [rows] = await tx.execute(
        `SELECT module_id AS moduleId, learner_user_id AS userId, item_ref AS itemRef FROM learning_progress WHERE ${moduleId ? 'module_id = ?' : 'learner_user_id = ?'}${moduleId && userId ? ' AND learner_user_id = ?' : ''}`,
        [moduleId, userId].filter((value) => value !== null));
      return rows;
    },
    async mark(tx, { moduleId, userId, itemRef, done }) {
      await tx.execute(done
        ? 'INSERT IGNORE INTO learning_progress (module_id, learner_user_id, item_ref) VALUES (?, ?, ?)'
        : 'DELETE FROM learning_progress WHERE module_id = ? AND learner_user_id = ? AND item_ref = ?', [moduleId, userId, itemRef]);
    },
  });
}
