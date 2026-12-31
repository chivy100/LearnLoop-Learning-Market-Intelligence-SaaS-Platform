import express from 'express';
import { createContentTypeGuard } from '../../http/error-handler.js';
import { requireRole } from '../../http/middleware/require-role.js';
import { createDuplicateSubmissionGuard } from '../../http/middleware/duplicate-guard.js';
import { validate } from '../../http/middleware/validate.js';
import { AppError } from '../../shared/errors/app-error.js';
import { createCommunityController, createPlatformModerationController } from './community.controller.js';
import { communityRequests } from './community.schemas.js';

export function createCommunityRouter({ communityService, authenticateMiddleware, rateLimiters, now = () => new Date() } = {}) {
  if (!communityService || typeof communityService.charter !== 'function' || typeof communityService.createGroup !== 'function') throw new Error('createCommunityRouter requires communityService');
  if (typeof authenticateMiddleware !== 'function') throw new Error('createCommunityRouter requires authenticateMiddleware');
  const { communityWriteUser: limitWrite, communityPublishUser: limitPublish, communityReportUser: limitReport } = rateLimiters ?? {};
  if (![limitWrite, limitPublish, limitReport].every((limiter) => typeof limiter === 'function')) throw new Error('createCommunityRouter requires its write limiters');
  const limitDraft = rateLimiters.communityDraftUser ?? limitWrite;
  const router = express.Router();
  const controller = createCommunityController({ communityService, now });
  const optionalAuth = (req, res, next) => {
    if (!req.headers.authorization) return next();
    return authenticateMiddleware(req, res, next);
  };
  const requiredAuth = (req, res, next) => authenticateMiddleware(req, res, next);
  const once = createDuplicateSubmissionGuard();
  const json = createContentTypeGuard({ allowedTypes: ['application/json'] });
  // Public references are plain ASCII. A hand-typed address with other letters names nothing.
  const reference = (_req, _res, next, value) => next(/^[\x21-\x7e]+$/u.test(value) ? undefined : new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', message: 'Community resource not found' }));
  router.param('groupId', reference);
  router.param('userId', reference);

  router.get('/charter', controller.charter);
  router.get('/groups', optionalAuth, controller.listPublicGroups);
  router.get('/groups/mine', requiredAuth, controller.myGroups);
  router.post('/groups', requiredAuth, limitPublish, json, validate({ body: communityRequests.createGroup }), once, controller.createGroup);
  router.get('/groups/:groupId', optionalAuth, controller.getGroup);
  router.get('/groups/:groupId/members', requiredAuth, controller.listGroupMembers);
  router.get('/groups/:groupId/join-requests', requiredAuth, controller.listJoinRequests);
  router.patch('/groups/:groupId', requiredAuth, limitWrite, json, validate({ body: communityRequests.updateGroup }), controller.updateGroup);
  router.post('/groups/:groupId/join', requiredAuth, limitWrite, json, validate({ body: communityRequests.charterOnly }), controller.joinGroup);
  router.post('/groups/:groupId/leave', requiredAuth, limitWrite, json, validate({ body: communityRequests.charterOnly }), controller.leaveGroup);
  router.patch('/groups/:groupId/members/:userId/status', requiredAuth, limitWrite, json, validate({ body: communityRequests.membershipDecision }), controller.reviewGroupMembership);
  router.patch('/groups/:groupId/members/:userId/role', requiredAuth, limitWrite, json, validate({ body: communityRequests.moderatorRole }), controller.assignGroupModerator);
  router.post('/groups/:groupId/members/:userId/ownership', requiredAuth, limitWrite, json, validate({ body: communityRequests.charterOnly }), controller.transferOwnership);
  router.post('/groups/:groupId/archive', requiredAuth, limitWrite, json, validate({ body: communityRequests.charterOnly }), controller.archiveGroup);
  router.post('/groups/:groupId/restore', requiredAuth, limitWrite, json, validate({ body: communityRequests.restoreGroup }), controller.restoreGroup);
  router.post('/groups/:groupId/ownership-offer/decision', requiredAuth, limitWrite, json, validate({ body: communityRequests.ownerOfferDecision }), controller.decideOwnerOffer);
  router.get('/groups/:groupId/blocked-members', requiredAuth, controller.listBlockedMembers);
  router.post('/groups/:groupId/members/:userId/remove', requiredAuth, limitWrite, json, validate({ body: communityRequests.memberReason }), controller.removeGroupMember);
  router.post('/groups/:groupId/members/:userId/block', requiredAuth, limitWrite, json, validate({ body: communityRequests.memberReason }), controller.blockGroupMember);
  router.post('/groups/:groupId/members/:userId/unblock', requiredAuth, limitWrite, json, validate({ body: communityRequests.noFields }), controller.unblockGroupMember);
  router.get('/groups/:groupId/tags', requiredAuth, controller.listGroupTags);
  router.get('/groups/:groupId/draft', requiredAuth, controller.getDraft);
  router.put('/groups/:groupId/draft', requiredAuth, limitDraft, json, validate({ body: communityRequests.draft }), controller.saveDraft);
  router.delete('/groups/:groupId/draft', requiredAuth, limitWrite, controller.discardDraft);
  router.put('/groups/:groupId/posts/:postId/bookmark', requiredAuth, limitWrite, controller.addBookmark);
  router.delete('/groups/:groupId/posts/:postId/bookmark', requiredAuth, limitWrite, controller.removeBookmark);
  router.get('/bookmarks', requiredAuth, controller.listBookmarks);
  router.post('/groups/:groupId/members/:userId/report', requiredAuth, limitReport, json, validate({ body: communityRequests.memberReport }), controller.reportMember);
  router.get('/groups/:groupId/member-reports', requiredAuth, controller.memberReports);
  router.post('/groups/:groupId/member-reports/:reportId/decision', requiredAuth, limitWrite, json, validate({ body: communityRequests.memberReportDecision }), controller.decideMemberReport);
  router.get('/groups/:groupId/posts', requiredAuth, controller.listThreads);
  router.post('/groups/:groupId/posts', requiredAuth, limitPublish, json, validate({ body: communityRequests.post }), once, controller.createPost);
  router.patch('/groups/:groupId/posts/:postId', requiredAuth, limitWrite, json, validate({ body: communityRequests.editPost }), controller.editPost);
  router.delete('/groups/:groupId/posts/:postId', requiredAuth, limitWrite, controller.deletePost);
  router.patch('/groups/:groupId/comments/:commentId', requiredAuth, limitWrite, json, validate({ body: communityRequests.editComment }), controller.editComment);
  router.delete('/groups/:groupId/comments/:commentId', requiredAuth, limitWrite, controller.deleteComment);
  router.get('/groups/:groupId/posts/:postId/comments', requiredAuth, controller.listThreadComments);
  router.post('/groups/:groupId/posts/:postId/comments', requiredAuth, limitPublish, json, validate({ body: communityRequests.comment }), once, controller.createComment);
  router.put('/groups/:groupId/items/:type/:id/reaction', requiredAuth, limitWrite, json, validate({ body: communityRequests.reaction }), controller.react);
  router.delete('/groups/:groupId/items/:type/:id/reaction', requiredAuth, limitWrite, controller.removeReaction);
  router.post('/reports', requiredAuth, limitReport, json, validate({ body: communityRequests.report }), controller.reportContent);
  router.get('/my-moderated', requiredAuth, controller.listMyModerated);
  router.post('/appeals', requiredAuth, limitReport, json, validate({ body: communityRequests.appeal }), controller.fileAppeal);
  router.get('/groups/:groupId/appeals', requiredAuth, controller.listAppeals);
  router.post('/groups/:groupId/appeals/:appealId/decision', requiredAuth, limitWrite, json, validate({ body: communityRequests.appealDecision }), controller.decideAppeal);
  router.get('/groups/:groupId/moderation-queue', requiredAuth, controller.groupModerationQueue);
  router.post('/groups/:groupId/reports/:reportId/claim', requiredAuth, limitWrite, json, validate({ body: communityRequests.claim }), controller.claimReport);
  router.post('/groups/:groupId/reports/:reportId/action', requiredAuth, limitWrite, json, validate({ body: communityRequests.moderation }), controller.moderateReport);
  return router;
}

export function createPlatformModerationRouter({ communityService, authenticateMiddleware, rateLimiters, now = () => new Date() } = {}) {
  if (!communityService || typeof communityService.platformModerationQueue !== 'function') throw new Error('createPlatformModerationRouter requires communityService');
  if (typeof authenticateMiddleware !== 'function') throw new Error('createPlatformModerationRouter requires authenticateMiddleware');
  if (typeof rateLimiters?.communityWriteUser !== 'function') throw new Error('createPlatformModerationRouter requires its write limiter');
  const router = express.Router();
  const controller = createPlatformModerationController({ communityService, now });
  const json = createContentTypeGuard({ allowedTypes: ['application/json'] });
  const moderators = requireRole('platform_moderator');
  router.get('/moderation-queue', authenticateMiddleware, moderators, controller.platformModerationQueue);
  router.get('/appeals', authenticateMiddleware, moderators, controller.listAppeals);
  router.post('/appeals/:appealId/decision', authenticateMiddleware, moderators, rateLimiters.communityWriteUser, json, validate({ body: communityRequests.appealDecision }), controller.decideAppeal);
  router.post('/reports/:reportId/claim', authenticateMiddleware, moderators, rateLimiters.communityWriteUser, json, validate({ body: communityRequests.claim }), controller.claimReport);
  router.post('/reports/:reportId/action', authenticateMiddleware, moderators, rateLimiters.communityWriteUser, json, validate({ body: communityRequests.moderation }), controller.moderateReport);
  return router;
}
