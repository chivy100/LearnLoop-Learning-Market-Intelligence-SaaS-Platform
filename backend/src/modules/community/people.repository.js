import { runListQuery } from '../../shared/list-query.js';
import { PROFILE_OPEN_TO_VIEWER } from '../growth/growth.repository.js';
import { READABLE_GROUP } from './community-content.repository.js';

const shown = (part) => `lp.${part}_visibility = 'public_in_community'`;
/** `target` chose to be listed and shares a study group with the viewer. Takes the viewer's id three times. */
const LISTED = `target.status = 'active' AND ${shown('directory')} AND ${PROFILE_OPEN_TO_VIEWER}`;
const viewerTimes3 = (id) => [id, id, id];

/** Only the parts the person shows. Search runs over these columns, so a hidden part cannot be found either. */
const PERSON = `target.id, target.public_id AS userId, target.display_name AS displayName,
  IF(${shown('headline')}, lp.headline, NULL) AS headline, IF(${shown('interests')}, lp.interests, NULL) AS interests,
  (SELECT f.public_id FROM stored_files f WHERE f.id = lp.avatar_file_id AND f.deleted_at IS NULL AND ${shown('photo')}) AS avatarId,
  (SELECT GROUP_CONCAT(cs.name ORDER BY cs.name SEPARATOR '\\n') FROM user_skills us JOIN canonical_skills cs ON cs.id = us.canonical_skill_id
    WHERE us.owner_user_id = target.id AND us.archived_at IS NULL AND ${shown('skills')}) AS skills`;
const FROM_PEOPLE = 'FROM users target JOIN learner_profiles lp ON lp.user_id = target.id';

export function createPeopleRepository() {
  return Object.freeze({
    /** Everyone the viewer may find, or only those they follow. */
    listPeople(tx, { viewerUserId, list, skillCode = null, followedOnly = false }) {
      const sql = `SELECT ${PERSON}, mf.created_at AS followedAt ${FROM_PEOPLE}
        ${followedOnly ? '' : 'LEFT '}JOIN member_follows mf ON mf.followed_user_id = target.id AND mf.follower_user_id = ?
        WHERE target.id <> ? AND ${LISTED}
        ${skillCode ? `AND ${shown('skills')} AND EXISTS (SELECT 1 FROM user_skills us JOIN canonical_skills cs ON cs.id = us.canonical_skill_id WHERE us.owner_user_id = target.id AND us.archived_at IS NULL AND cs.code = ?)` : ''}`;
      return runListQuery(tx, sql, [viewerUserId, viewerUserId, ...viewerTimes3(viewerUserId), ...(skillCode ? [skillCode] : [])], list);
    },
    /** Who follows this person. A name only; the profile link follows the usual rule. */
    listFollowers(tx, { userId, list }) {
      return runListQuery(tx, `SELECT target.id, target.public_id AS userId, target.display_name AS displayName, mf.created_at AS followedAt, ${PROFILE_OPEN_TO_VIEWER} AS profileOpen
        FROM member_follows mf JOIN users target ON target.id = mf.follower_user_id AND target.status = 'active' WHERE mf.followed_user_id = ?`, [...viewerTimes3(userId), userId], list);
    },
    async findListed(tx, { viewerUserId, userPublicId }) {
      const [rows] = await tx.execute(`SELECT target.id ${FROM_PEOPLE} WHERE target.public_id = ? AND target.id <> ? AND ${LISTED} LIMIT 1`, [userPublicId, viewerUserId, ...viewerTimes3(viewerUserId)]);
      return rows[0] ?? null;
    },
    async isListed(tx, userId) {
      const [rows] = await tx.execute(`SELECT 1 FROM learner_profiles lp WHERE lp.user_id = ? AND ${shown('directory')} LIMIT 1`, [userId]);
      return rows.length > 0;
    },
    async follow(tx, { followerId, followedId }) {
      const [result] = await tx.execute('INSERT IGNORE INTO member_follows (follower_user_id, followed_user_id) VALUES (?, ?)', [followerId, followedId]);
      return result.affectedRows > 0;
    },
    /** By public id, so that a follow can always be ended, also after the other person left the directory. */
    async unfollow(tx, { followerPublicId = null, followerId = null, followedPublicId = null, followedId = null }) {
      const [end, own] = followedPublicId ? ['followed_user_id', 'follower_user_id'] : ['follower_user_id', 'followed_user_id'];
      await tx.execute(`DELETE FROM member_follows WHERE ${own} = ? AND ${end} = (SELECT id FROM users WHERE public_id = ?)`, [followerId ?? followedId, followedPublicId ?? followerPublicId]);
    },
    /** What followed people wrote, in groups the viewer can read. Someone who left the directory drops out. */
    listFeed(tx, { viewerUserId, list }) {
      return runListQuery(tx, `SELECT p.id AS postId, p.title, LEFT(p.body, 240) AS excerpt, sg.public_id AS groupPublicId, sg.name AS groupName, p.created_at AS createdAt,
          target.public_id AS authorPublicId, target.display_name AS authorDisplayName
        FROM member_follows mf JOIN users target ON target.id = mf.followed_user_id JOIN learner_profiles lp ON lp.user_id = target.id
        JOIN community_posts p ON p.author_user_id = target.id AND p.visibility_status = 'visible'
        JOIN study_groups sg ON sg.id = p.study_group_id JOIN users viewer ON viewer.id = mf.follower_user_id
        WHERE mf.follower_user_id = ? AND ${LISTED} AND ${READABLE_GROUP}`, [viewerUserId, ...viewerTimes3(viewerUserId)], list);
    },
  });
}
