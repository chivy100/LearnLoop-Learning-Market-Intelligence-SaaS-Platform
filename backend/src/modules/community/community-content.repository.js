import { runListQuery } from '../../shared/list-query.js';
import { internalMemberSql } from './group-owner-rule.js';

/**
 * Attachments, tags, bookmarks, drafts and member reports of study groups. Every query is
 * parameterized and runs inside the caller's transaction.
 */

const marks = (items) => items.map(() => '?').join(', ');

/**
 * SQL condition: the user row `viewer` may read what was written in the group row `sg`: a public
 * group, or one they belong to; an organization's internal group also needs their role there.
 */
export const READABLE_GROUP = `((sg.status = 'active' AND sg.visibility = 'public') OR EXISTS (
      SELECT 1 FROM group_memberships read_gm WHERE read_gm.study_group_id = sg.id AND read_gm.user_id = viewer.id AND read_gm.status = 'active'))
    AND (sg.visibility <> 'org_restricted' OR ${internalMemberSql({ user: 'viewer', group: 'sg' })})`;

const runsGroup = `EXISTS (SELECT 1 FROM group_memberships run_gm WHERE run_gm.study_group_id = sg.id AND run_gm.user_id = viewer.id
      AND run_gm.status = 'active' AND run_gm.role_code IN ('group_owner', 'group_moderator'))`;

export function createCommunityContentRepository() {
  return Object.freeze({
    /**
     * Who besides the uploader may open a file of a post: whoever can read the post, the people who run
     * the group (also for hidden posts), and a platform moderator once a report reached the platform.
     */
    async mayOpenPostFile(tx, { viewerUserId, fileRowId }) {
      const [rows] = await tx.execute(
        `SELECT 1 AS allowed FROM community_post_files pf
           JOIN community_posts p ON p.id = pf.community_post_id
           JOIN study_groups sg ON sg.id = p.study_group_id
           JOIN users viewer ON viewer.id = ? AND viewer.status = 'active'
          WHERE pf.stored_file_id = ? AND (
            (p.visibility_status = 'visible' AND ${READABLE_GROUP})
            OR (${runsGroup} AND ${READABLE_GROUP})
            OR (EXISTS (SELECT 1 FROM platform_role_grants g WHERE g.user_id = viewer.id AND g.role_code = 'platform_moderator' AND g.status = 'active')
                AND EXISTS (SELECT 1 FROM content_reports cr WHERE cr.post_id = p.id AND cr.escalated_at IS NOT NULL)))
          LIMIT 1`,
        [viewerUserId, fileRowId],
      );
      return rows.length > 0;
    },

    // --- Attachments ---
    async listPostFiles(tx, postIds) {
      if (!postIds.length) return [];
      const [rows] = await tx.execute(
        `SELECT pf.community_post_id AS postId, pf.position, pf.alt_text AS alt, f.id AS fileRowId, f.public_id AS fileId, f.original_name AS name,
              f.media_type AS mediaType, f.byte_size AS byteSize, f.width, f.height, f.scan_status AS scanStatus
           FROM community_post_files pf JOIN stored_files f ON f.id = pf.stored_file_id AND f.deleted_at IS NULL
          WHERE pf.community_post_id IN (${marks(postIds)})
          ORDER BY pf.community_post_id, pf.position, pf.id`,
        postIds,
      );
      return rows;
    },

    async addPostFile(tx, { postId, fileRowId, position, alt }) {
      await tx.execute('INSERT INTO community_post_files (community_post_id, stored_file_id, position, alt_text) VALUES (?, ?, ?, ?)', [postId, fileRowId, position, alt]);
    },

    async updatePostFile(tx, { postId, fileRowId, position, alt }) {
      await tx.execute('UPDATE community_post_files SET position = ?, alt_text = ? WHERE community_post_id = ? AND stored_file_id = ?', [position, alt, postId, fileRowId]);
    },

    async removePostFile(tx, { postId, fileRowId }) {
      await tx.execute('DELETE FROM community_post_files WHERE community_post_id = ? AND stored_file_id = ?', [postId, fileRowId]);
    },

    // --- Tags ---
    async listTags(tx, postIds) {
      if (!postIds.length) return [];
      const [rows] = await tx.execute(`SELECT community_post_id AS postId, tag FROM community_post_tags WHERE community_post_id IN (${marks(postIds)}) ORDER BY community_post_id, tag`, postIds);
      return rows;
    },

    /** The tags used most in one group, to offer as filters. */
    async listGroupTags(tx, groupId) {
      const [rows] = await tx.execute(
        `SELECT t.tag, COUNT(*) AS uses FROM community_post_tags t JOIN community_posts p ON p.id = t.community_post_id
          WHERE p.study_group_id = ? AND p.visibility_status = 'visible'
          GROUP BY t.tag ORDER BY uses DESC, t.tag LIMIT 20`,
        [groupId],
      );
      return rows.map((row) => row.tag);
    },

    async replaceTags(tx, { postId, tags }) {
      await tx.execute('DELETE FROM community_post_tags WHERE community_post_id = ?', [postId]);
      for (const tag of tags) await tx.execute('INSERT INTO community_post_tags (community_post_id, tag) VALUES (?, ?)', [postId, tag]);
    },

    // --- Bookmarks ---
    async addBookmark(tx, { userId, postId }) {
      await tx.execute('INSERT IGNORE INTO community_post_bookmarks (user_id, community_post_id) VALUES (?, ?)', [userId, postId]);
    },

    async removeBookmark(tx, { userId, postId }) {
      await tx.execute('DELETE FROM community_post_bookmarks WHERE user_id = ? AND community_post_id = ?', [userId, postId]);
    },

    /** Saved posts the person can still read; a post that was removed or a group they left drops out. */
    async listBookmarks(tx, { userId, list }) {
      const select = `SELECT p.id AS postId, p.title, LEFT(p.body, 240) AS excerpt, sg.public_id AS groupPublicId, sg.name AS groupName,
            p.created_at AS createdAt, b.created_at AS savedAt,
            CASE WHEN u.status = 'disabled_pseudonymized' THEN '[Deleted User]' ELSE u.display_name END AS authorDisplayName
          FROM community_post_bookmarks b
          JOIN community_posts p ON p.id = b.community_post_id AND p.visibility_status = 'visible'
          JOIN study_groups sg ON sg.id = p.study_group_id
          JOIN users u ON u.id = p.author_user_id
          JOIN users viewer ON viewer.id = b.user_id
          WHERE b.user_id = ? AND ${READABLE_GROUP}`;
      return runListQuery(tx, select, [userId], list);
    },

    // --- Drafts ---
    async findDraft(tx, { userId, groupId }) {
      const [rows] = await tx.execute(
        `SELECT post_type AS postType, title, body, tags_json AS tagsJson, files_json AS filesJson, updated_at AS updatedAt
           FROM community_post_drafts WHERE user_id = ? AND study_group_id = ?`,
        [userId, groupId],
      );
      return rows[0] ?? null;
    },

    async saveDraft(tx, { userId, groupId, postType, title, body, tagsJson, filesJson }) {
      await tx.execute(
        `INSERT INTO community_post_drafts (user_id, study_group_id, post_type, title, body, tags_json, files_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE post_type = VALUES(post_type), title = VALUES(title), body = VALUES(body),
           tags_json = VALUES(tags_json), files_json = VALUES(files_json), updated_at = UTC_TIMESTAMP(3)`,
        [userId, groupId, postType, title, body, tagsJson, filesJson],
      );
    },

    async deleteDraft(tx, { userId, groupId }) {
      await tx.execute('DELETE FROM community_post_drafts WHERE user_id = ? AND study_group_id = ?', [userId, groupId]);
    },

    /** Uploads of this person that a draft can still use. */
    async listUnusedUploads(tx, { userId, fileIds }) {
      if (!fileIds.length) return [];
      const [rows] = await tx.execute(
        `SELECT public_id AS fileId, original_name AS name, media_type AS mediaType, byte_size AS byteSize, width, height, scan_status AS scanStatus
           FROM stored_files WHERE owner_user_id = ? AND purpose IN ('post_image', 'post_document')
            AND attached_at IS NULL AND deleted_at IS NULL AND public_id IN (${marks(fileIds)})`,
        [userId, ...fileIds],
      );
      return rows;
    },

    // --- New accounts ---
    /** How much someone whose account is younger than a day has written in the last day. */
    async recentWritingOfNewAccount(tx, { userId, kind }) {
      const table = kind === 'post' ? 'community_posts' : 'post_comments';
      const [rows] = await tx.execute(
        `SELECT COUNT(c.id) AS total FROM users u
           LEFT JOIN ${table} c ON c.author_user_id = u.id AND c.created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 24 HOUR)
          WHERE u.id = ? AND u.created_at > DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 24 HOUR)
          GROUP BY u.id`,
        [userId],
      );
      return rows.length ? Number(rows[0].total) : null;
    },

    // --- Member reports ---
    async findActiveMemberByPublicId(tx, { groupId, userPublicId }) {
      const [rows] = await tx.execute(
        `SELECT u.id AS userId, gm.role_code AS roleCode FROM users u JOIN group_memberships gm ON gm.user_id = u.id
          WHERE u.public_id = ? AND gm.study_group_id = ? AND gm.status = 'active' LIMIT 1`,
        [userPublicId, groupId],
      );
      return rows[0] ?? null;
    },

    async insertMemberReport(tx, { groupId, reporterUserId, reportedUserId, reasonCode, details }) {
      const [result] = await tx.execute(
        'INSERT INTO group_member_reports (study_group_id, reporter_user_id, reported_user_id, reason_code, reason_detail) VALUES (?, ?, ?, ?, ?)',
        [groupId, reporterUserId, reportedUserId, reasonCode, details],
      );
      return result.insertId;
    },

    async listMemberReports(tx, { groupId, viewerUserId, list }) {
      const name = (alias) => `CASE WHEN ${alias}.status = 'disabled_pseudonymized' THEN '[Deleted User]' ELSE ${alias}.display_name END`;
      const select = `SELECT r.id AS reportId, r.reason_code AS reasonCategory, r.reason_detail AS details, r.status,
            r.handled_note AS handledNote, r.handled_at AS handledAt, r.created_at AS createdAt,
            reported.public_id AS memberPublicId, ${name('reported')} AS memberName, ${name('handler')} AS handledByName,
            r.reporter_user_id <=> ? AS reportedByMe
          FROM group_member_reports r
          JOIN users reported ON reported.id = r.reported_user_id
          LEFT JOIN users handler ON handler.id = r.handled_by_user_id
          WHERE r.study_group_id = ? AND r.reported_user_id <> ?`;
      return runListQuery(tx, select, [viewerUserId, groupId, viewerUserId], list);
    },

    async findMemberReportForUpdate(tx, { reportId, groupId }) {
      const [rows] = await tx.execute(
        'SELECT id, reporter_user_id AS reporterUserId, reported_user_id AS reportedUserId, status FROM group_member_reports WHERE id = ? AND study_group_id = ? FOR UPDATE',
        [reportId, groupId],
      );
      return rows[0] ?? null;
    },

    async decideMemberReport(tx, { reportId, status, note, handlerUserId }) {
      await tx.execute(
        'UPDATE group_member_reports SET status = ?, handled_note = ?, handled_by_user_id = ?, handled_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?',
        [status, note, handlerUserId, reportId],
      );
    },
  });
}
