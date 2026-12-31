import { AppError } from '../../shared/errors/app-error.js';
import { parseListQuery } from '../../shared/list-query.js';

const PEOPLE = { search: ['displayName', 'headline', 'interests', 'skills'], sorts: { name: 'displayName', followedAt: 'followedAt' }, defaultSort: 'name', tiebreak: 'id' };
const FOLLOWERS = { search: ['displayName'], sorts: { name: 'displayName', followedAt: 'followedAt' }, defaultSort: 'followedAt', defaultOrder: 'desc', tiebreak: 'id' };
const FEED = { search: ['title', 'authorDisplayName'], sorts: { createdAt: 'createdAt' }, defaultSort: 'createdAt', defaultOrder: 'desc', tiebreak: 'postId' };
const REFERENCE = /^[\x21-\x7e]{1,64}$/u;
const words = (value) => (value ? String(value).split('\n').filter(Boolean) : []);

/** The member directory and who follows whom. Both only reach people who share a study group and chose to be listed. */
export function createPeopleService({ dbGateway, repository, notifier }) {
  const signedIn = (authContext) => {
    if (!authContext?.userId) throw new AppError({ statusCode: 401, code: 'UNAUTHORIZED', message: 'Authentication required' });
    return String(authContext.userId);
  };
  const notFound = () => new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', message: 'Member not found' });
  const reference = (value) => { if (!REFERENCE.test(String(value))) throw notFound(); return value; };
  const person = (row) => ({ userId: row.userId, displayName: row.displayName, headline: row.headline, interests: words(row.interests), skills: words(row.skills), avatarId: row.avatarId, followed: row.followedAt !== null });
  const page = (spec, query) => parseListQuery({ limit: '20', ...query }, spec);

  async function people(authContext, query, followedOnly) {
    const viewerUserId = signedIn(authContext);
    const list = page(PEOPLE, query);
    const skillCode = typeof query?.skill === 'string' && /^[\x21-\x7e]{1,80}$/u.test(query.skill) ? query.skill : null;
    return dbGateway.withTransaction(async (tx) => {
      const { rows, pagination } = await repository.listPeople(tx, { viewerUserId, list, skillCode, followedOnly });
      return { items: rows.map(person), pagination };
    });
  }
  return Object.freeze({
    directory: ({ authContext, query }) => people(authContext, query, false),
    following: ({ authContext, query }) => people(authContext, query, true),
    async followers({ authContext, query }) {
      const userId = signedIn(authContext);
      const list = page(FOLLOWERS, query);
      return dbGateway.withTransaction(async (tx) => {
        const { rows, pagination } = await repository.listFollowers(tx, { userId, list });
        return { items: rows.map((row) => ({ userId: row.userId, displayName: row.displayName, followedAt: row.followedAt, profileOpen: Boolean(Number(row.profileOpen)) })), pagination };
      });
    },
    async feed({ authContext, query }) {
      const viewerUserId = signedIn(authContext);
      const list = page(FEED, query);
      return dbGateway.withTransaction(async (tx) => {
        const { rows, pagination } = await repository.listFeed(tx, { viewerUserId, list });
        return { items: rows.map((row) => ({ ...row, postId: String(row.postId) })), pagination };
      });
    },
    async status({ authContext }) {
      const userId = signedIn(authContext);
      return dbGateway.withTransaction(async (tx) => ({ listed: await repository.isListed(tx, userId) }));
    },
    async follow({ authContext, userId }) {
      const followerId = signedIn(authContext);
      return dbGateway.withTransaction(async (tx) => {
        const target = await repository.findListed(tx, { viewerUserId: followerId, userPublicId: reference(userId) });
        if (!target) throw notFound();
        // One unread notice at a time, however often someone follows and stops.
        if (await repository.follow(tx, { followerId, followedId: target.id })) await notifier.notify(tx, { event: 'MEMBER_FOLLOWED', to: target.id, actorUserId: followerId, subjectRef: 'followers' });
        return { followed: true };
      });
    },
    async unfollow({ authContext, userId }) {
      const followerId = signedIn(authContext);
      return dbGateway.withTransaction(async (tx) => { await repository.unfollow(tx, { followerId, followedPublicId: reference(userId) }); return { followed: false }; });
    },
    async removeFollower({ authContext, userId }) {
      const followedId = signedIn(authContext);
      return dbGateway.withTransaction(async (tx) => { await repository.unfollow(tx, { followedId, followerPublicId: reference(userId) }); return { removed: true }; });
    },
  });
}
