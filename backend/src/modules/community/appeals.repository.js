import { runListQuery } from '../../shared/list-query.js';

export const APPEAL_DAYS = 14;
const TAKEN_DOWN = "('hide_content', 'remove_content')";
const PLATFORM = "('platform_moderator', 'platform_admin')";
const lastDecision = (column, id) => `(SELECT MAX(x.id) FROM moderation_actions x WHERE x.${column} = ${id} AND x.action_type IN ${TAKEN_DOWN})`;
const deadline = `DATE_ADD(ma.created_at, INTERVAL ${APPEAL_DAYS} DAY)`;
const activeModerator = (platform) => (platform
  ? "EXISTS (SELECT 1 FROM platform_role_grants g WHERE g.user_id = u.id AND g.role_code = 'platform_moderator' AND g.status = 'active') AND NOT EXISTS (SELECT 1 FROM study_groups sg JOIN org_memberships om ON om.organization_id = sg.organization_id AND om.status = 'active' WHERE sg.id = ? AND om.user_id = u.id)"
  : "EXISTS (SELECT 1 FROM group_memberships gm WHERE gm.study_group_id = ? AND gm.user_id = u.id AND gm.status = 'active' AND gm.role_code IN ('group_owner', 'group_moderator'))");

export function createAppealsRepository() {
  return Object.freeze({
    /** The author's own hidden or removed writing, the kind of violation, and the appeal if there is one. */
    listMine(tx, { userId, list }) {
      const part = (type, words, from, column, id) => `SELECT CONCAT('${type}-', ${id}) AS contentKey, '${type}' AS targetType, ${id} AS targetId, ${words} AS excerpt, sg.public_id AS groupPublicId, sg.name AS groupName,
          IF(ma.action_type = 'remove_content', 'remove', 'hide') AS decision, ma.created_at AS decidedAt, ${deadline} AS appealUntil,
          (ap.id IS NULL AND sg.status = 'active' AND ${deadline} > UTC_TIMESTAMP(3)) AS canAppeal, cr.reason_code AS reasonCategory,
          ap.status AS appealStatus, ap.reason_text AS appealReason, ap.decision_note AS appealNote, ap.decided_at AS appealDecidedAt
        FROM ${from} JOIN study_groups sg ON sg.id = p.study_group_id JOIN moderation_actions ma ON ma.id = ${lastDecision(column, id)}
        LEFT JOIN content_reports cr ON cr.id = ma.content_report_id LEFT JOIN content_appeals ap ON ap.moderation_action_id = ma.id`;
      const hidden = "IN ('hidden_by_mod', 'removed_by_mod')";
      return runListQuery(tx, `${part('post', 'p.title', 'community_posts p', 'post_id', 'p.id')} WHERE p.author_user_id = ? AND p.visibility_status ${hidden}
        UNION ALL ${part('comment', 'LEFT(c.body, 240)', 'post_comments c JOIN community_posts p ON p.id = c.community_post_id', 'comment_id', 'c.id')} WHERE c.author_user_id = ? AND c.visibility_status ${hidden}`, [userId, userId], list);
    },
    /** The author's content, locked, with the decision that took it down. */
    async findTakenDown(tx, { targetType, targetId, userId }) {
      const [table, from, column] = targetType === 'post' ? ['t', 'community_posts t', 'post_id'] : ['p', 'post_comments t JOIN community_posts p ON p.id = t.community_post_id', 'comment_id'];
      const [rows] = await tx.execute(`SELECT t.id, ${table}.study_group_id AS groupId FROM ${from} WHERE t.id = ? AND t.author_user_id = ? AND t.visibility_status IN ('hidden_by_mod', 'removed_by_mod') LIMIT 1 FOR UPDATE`, [targetId, userId]);
      if (!rows[0]) return null;
      const [actions] = await tx.execute(`SELECT ma.id AS actionId, ma.moderator_user_id AS moderatorId, ma.moderator_scope IN ${PLATFORM} AS platform, ${deadline} > UTC_TIMESTAMP(3) AS inTime,
          sg.id AS groupId, sg.public_id AS groupPublicId, sg.name AS groupName, sg.organization_id AS organizationId, sg.status AS groupStatus,
          EXISTS (SELECT 1 FROM content_appeals ap JOIN moderation_actions older ON older.id = ap.moderation_action_id WHERE older.${column} = ? AND (ap.status = 'pending' OR ap.moderation_action_id = ma.id)) AS alreadyAsked
        FROM moderation_actions ma JOIN study_groups sg ON sg.id = ? WHERE ma.id = ${lastDecision(column, '?')}`, [targetId, rows[0].groupId, targetId]);
      return actions[0] ?? null;
    },
    async insert(tx, { actionId, groupId, userId, reason }) {
      const [result] = await tx.execute('INSERT INTO content_appeals (moderation_action_id, study_group_id, appellant_user_id, reason_text) VALUES (?, ?, ?, ?)', [actionId, groupId, userId, reason]);
      return result.insertId;
    },
    /** Appeals against decisions of one group's moderators, or of the platform's. */
    listForModerators(tx, { groupId = null, viewerUserId, list }) {
      return runListQuery(tx, `SELECT ap.id AS appealId, ap.status, ap.reason_text AS appealReason, ap.created_at AS createdAt, ap.decided_at AS appealDecidedAt, ap.decision_note AS appealNote, decider.display_name AS appealDecidedBy,
          IF(ma.post_id IS NULL, 'comment', 'post') AS targetType, COALESCE(p.title, '') AS contentTitle, COALESCE(p.body, c.body) AS contentBody, COALESCE(p.visibility_status, c.visibility_status) AS visibilityStatus,
          IF(ma.action_type = 'remove_content', 'remove', 'hide') AS decision, ma.created_at AS decidedAt, ma.reason_text AS decisionReason, moderator.display_name AS decidedByName, cr.reason_code AS reasonCategory,
          IF(author.status = 'disabled_pseudonymized', NULL, author.display_name) AS authorDisplayName, sg.id AS groupId, sg.name AS groupName,
          ma.moderator_user_id AS moderatorId, ap.appellant_user_id AS authorId, cr.reporter_user_id AS reporterId, ma.moderator_user_id = ? AS decidedByMe
        FROM content_appeals ap JOIN moderation_actions ma ON ma.id = ap.moderation_action_id JOIN study_groups sg ON sg.id = ap.study_group_id AND sg.status = 'active'
        JOIN users author ON author.id = ap.appellant_user_id JOIN users moderator ON moderator.id = ma.moderator_user_id LEFT JOIN users decider ON decider.id = ap.decided_by_user_id
        LEFT JOIN content_reports cr ON cr.id = ma.content_report_id LEFT JOIN community_posts p ON p.id = ma.post_id LEFT JOIN post_comments c ON c.id = ma.comment_id
        WHERE ap.status <> 'withdrawn' AND ma.moderator_scope ${groupId === null ? `IN ${PLATFORM} AND (sg.organization_id IS NULL OR EXISTS (SELECT 1 FROM organizations o WHERE o.id = sg.organization_id AND o.status = 'approved'))` : "= 'group_moderator' AND ap.study_group_id = ?"}`,
      [viewerUserId, ...(groupId === null ? [] : [groupId])], list);
    },
    async findGroupPublicId(tx, appealId) {
      const [rows] = await tx.execute('SELECT sg.public_id AS publicId FROM content_appeals ap JOIN study_groups sg ON sg.id = ap.study_group_id WHERE ap.id = ? LIMIT 1', [appealId]);
      return rows[0]?.publicId ?? null;
    },
    async findForUpdate(tx, { appealId, groupId, platform }) {
      const [rows] = await tx.execute(`SELECT ap.id, ap.status, ap.appellant_user_id AS authorId, ma.moderator_user_id AS moderatorId, ma.content_report_id AS reportId, ma.post_id AS postId, ma.comment_id AS commentId, cr.reporter_user_id AS reporterId
        FROM content_appeals ap JOIN moderation_actions ma ON ma.id = ap.moderation_action_id LEFT JOIN content_reports cr ON cr.id = ma.content_report_id
        WHERE ap.id = ? AND ap.study_group_id = ? AND ma.moderator_scope ${platform ? `IN ${PLATFORM}` : "= 'group_moderator'"} LIMIT 1 FOR UPDATE OF ap`, [appealId, groupId]);
      return rows[0] ?? null;
    },
    /** Moderators who neither made the decision, wrote the content nor reported it. */
    async otherDeciders(tx, { groupId, platform, moderatorId, authorId, reporterId = null }) {
      const [rows] = await tx.execute(`SELECT u.id FROM users u WHERE u.status = 'active' AND u.id <> ? AND u.id <> ? AND u.id <> ? AND ${activeModerator(platform)} LIMIT 200`, [moderatorId, authorId, reporterId ?? 0, groupId]);
      return rows.map((row) => row.id);
    },
    async decide(tx, { appealId, status, userId, note }) {
      await tx.execute('UPDATE content_appeals SET status = ?, decided_by_user_id = ?, decision_note = ?, decided_at = UTC_TIMESTAMP(3) WHERE id = ?', [status, userId, note, appealId]);
    },
    /** Content that came back another way answers the appeal that was waiting. */
    async closePending(tx, { targetType, targetId, userId }) {
      await tx.execute(`UPDATE content_appeals SET status = 'overturned', decided_by_user_id = ?, decided_at = UTC_TIMESTAMP(3) WHERE status = 'pending'
        AND moderation_action_id IN (SELECT id FROM moderation_actions WHERE ${targetType === 'post' ? 'post_id' : 'comment_id'} = ?)`, [userId, targetId]);
    },
  });
}
