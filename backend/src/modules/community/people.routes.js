import express from 'express';
import { sendSuccess } from '../../http/error-handler.js';

/** Member directory and following. Mounted under /api/v1/community/people. */
export function createPeopleRouter({ peopleService, authenticateMiddleware, rateLimiters, now = () => new Date() }) {
  const { personalGrowthUser: read, communityWriteUser: write } = rateLimiters ?? {};
  if (![read, write, authenticateMiddleware].every((middleware) => typeof middleware === 'function')) throw new Error('People routes require authentication and their limiters');
  const router = express.Router();
  const call = (method) => async (req, res) => {
    const result = await peopleService[method]({ authContext: req.auth, query: req.query, ...req.params });
    return sendSuccess(res, { ...(result.pagination ? { data: result.items, pagination: result.pagination } : { data: result }), requestId: req.requestId, now });
  };
  router.use(authenticateMiddleware);
  router.get('/', read, call('directory'));
  router.get('/status', read, call('status'));
  router.get('/following', read, call('following'));
  router.get('/followers', read, call('followers'));
  router.get('/feed', read, call('feed'));
  router.put('/:userId/follow', write, call('follow'));
  router.delete('/:userId/follow', write, call('unfollow'));
  router.delete('/followers/:userId', write, call('removeFollower'));
  return router;
}
