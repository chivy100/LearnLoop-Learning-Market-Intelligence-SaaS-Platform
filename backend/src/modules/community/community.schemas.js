import { z } from 'zod';
import { AppError } from '../../shared/errors/app-error.js';
import { any, flag, id, text as textField } from '../../shared/request-fields.js';

const acknowledged = (shape = {}) => z.strictObject({ ...shape, charterAcknowledged: any });

export const communityRequests = Object.freeze({
  createGroup: acknowledged({ name: textField, topic: textField, description: textField, visibility: any, organizationId: any, allowDuplicateName: flag }),
  updateGroup: acknowledged({ name: textField, topic: textField, description: textField, allowDuplicateName: flag }),
  charterOnly: acknowledged(),
  restoreGroup: acknowledged({ allowDuplicateName: flag }),
  membershipDecision: acknowledged({ decision: any }),
  moderatorRole: acknowledged({ roleCode: any }),
  post: acknowledged({ postType: any, title: textField, body: textField, tags: any, attachments: any }),
  draft: z.strictObject({ postType: any, title: textField, body: textField, tags: any, attachments: any }),
  memberReport: z.strictObject({ reasonCategory: textField, details: textField }),
  memberReportDecision: z.strictObject({ decision: any, note: textField }),
  appeal: z.strictObject({ targetType: any, targetId: id, reason: textField }),
  appealDecision: z.strictObject({ decision: any, note: textField }),
  comment: acknowledged({ body: textField, parentCommentId: id }),
  reaction: acknowledged({ reactionType: any }),
  report: z.strictObject({ groupId: textField, postId: id, commentId: id, reasonCategory: textField, details: textField }),
  claim: z.looseObject({ severity: any, takeOver: any }),
  moderation: z.strictObject({ action: any, moderatorReason: textField }),
  editPost: acknowledged({ title: textField, body: textField, tags: any, attachments: any }),
  editComment: acknowledged({ body: textField }),
  memberReason: z.strictObject({ reason: textField }),
  ownerOfferDecision: z.strictObject({ decision: any }),
  noFields: z.strictObject({}).nullish(),
});

const GROUP_VISIBILITIES = new Set(['public', 'restricted', 'org_restricted']);
const REACTION_TYPES = new Map([['LIKE', 'like'], ['HELPFUL', 'helpful'], ['INSIGHTFUL', 'insightful'], ['THANKS', 'thanks']]);
const MODERATION_ACTIONS = new Set(['hide', 'remove', 'restore', 'warn', 'dismiss', 'escalate']);

function invalid(field, message, code = 'VALIDATION_ERROR') {
  return new AppError({ statusCode: 422, code, message, details: [{ field, issue: code, message }] });
}

function object(value, allowed, field = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(field, 'A request object is required');
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw invalid(field, 'The request contains unsupported fields');
}

export function unicodeCharLength(value) {
  return Array.from(String(value).normalize('NFC')).length;
}

function text(value, field, { min = 1, max, allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw invalid(field, `${field} must be text`);
  const normalized = value.normalize('NFC');
  const trimmed = normalized.trim();
  const candidate = allowEmpty ? normalized : trimmed;
  const length = unicodeCharLength(candidate);
  if ((!allowEmpty && length < min) || length > max) {
    throw invalid(field, `${field} must contain ${min} to ${max} Unicode characters`, 'CHARACTER_LIMIT_EXCEEDED');
  }
  return candidate;
}

export function requireCharterAcknowledgement(value) {
  if (value !== true) throw invalid('charterAcknowledged', 'Read and acknowledge the Community Charter before continuing');
  return true;
}

export function parseCreateGroup(input) {
  object(input, ['name', 'topic', 'description', 'visibility', 'organizationId', 'allowDuplicateName', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (!GROUP_VISIBILITIES.has(input.visibility)) throw invalid('visibility', 'Choose a supported group visibility');
  if (input.visibility === 'org_restricted' && typeof input.organizationId !== 'string') throw invalid('organizationId', 'An organization is required for an organization-restricted group');
  if (input.visibility !== 'org_restricted' && input.organizationId !== undefined) throw invalid('organizationId', 'Organization scope is only valid for organization-restricted groups');
  return Object.freeze({
    name: text(input.name, 'name', { max: 160 }),
    topic: text(input.topic, 'topic', { max: 160 }),
    description: input.description === undefined || input.description === null ? null : text(input.description, 'description', { max: 1000, allowEmpty: true }),
    visibility: input.visibility,
    organizationId: input.organizationId ?? null,
    allowDuplicateName: input.allowDuplicateName === true,
  });
}

export function parseGroupUpdate(input) {
  object(input, ['name', 'topic', 'description', 'allowDuplicateName', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (!['name', 'topic', 'description'].some((field) => Object.hasOwn(input, field))) throw invalid('body', 'At least one group field must be provided');
  return Object.freeze({
    ...(Object.hasOwn(input, 'name') ? { name: text(input.name, 'name', { max: 160 }) } : {}),
    ...(Object.hasOwn(input, 'topic') ? { topic: text(input.topic, 'topic', { max: 160 }) } : {}),
    ...(Object.hasOwn(input, 'description') ? { description: input.description === null ? null : text(input.description, 'description', { max: 1000, allowEmpty: true }) } : {}),
  });
}

export function parseContentEdit(input, targetType) {
  object(input, [...(targetType === 'post' ? ['title', 'tags', 'attachments'] : []), 'body', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (targetType !== 'post') return Object.freeze({ title: null, body: text(input.body, 'body', { max: 1500 }) });
  // Tags and files that are not sent stay as they are.
  return Object.freeze({
    title: text(input.title, 'title', { max: 200 }),
    body: text(input.body, 'body', { max: 5000 }),
    ...(input.tags === undefined ? {} : { tags: parseTags(input.tags) }),
    ...(input.attachments === undefined ? {} : { attachments: parseAttachments(input.attachments) }),
  });
}

export const POST_LIMITS = Object.freeze({ tags: 5, tagLength: 30, images: 6, documents: 3, altLength: 200 });
const TAG = /^[\p{L}\p{N}][\p{L}\p{N} .+#_-]*$/u;
const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** One written form per tag: trimmed, single spaces, lower case, no leading #. */
export function normalizeTag(value) {
  return String(value).normalize('NFC').trim().replace(/^#+/u, '').replace(/\s+/gu, ' ').trim().toLowerCase();
}

export function parseTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== 'string')) throw invalid('tags', 'Tags must be a list of words');
  const tags = [...new Set(value.map(normalizeTag).filter(Boolean))];
  if (tags.length > POST_LIMITS.tags) throw invalid('tags', `Use at most ${POST_LIMITS.tags} tags`, 'TOO_MANY_TAGS');
  if (tags.some((tag) => unicodeCharLength(tag) > POST_LIMITS.tagLength || !TAG.test(tag))) throw invalid('tags', 'A tag uses letters, numbers, spaces or . + # _ - and at most 30 characters', 'TAG_INVALID');
  return tags;
}

export function parseAttachments(value) {
  if (value === undefined || value === null) return [];
  const max = POST_LIMITS.images + POST_LIMITS.documents;
  if (!Array.isArray(value) || value.length > max) throw invalid('attachments', `Attach at most ${max} files`, 'TOO_MANY_FILES');
  const items = value.map((item) => {
    object(item, ['fileId', 'alt'], 'attachments');
    if (typeof item.fileId !== 'string' || !FILE_ID.test(item.fileId)) throw invalid('attachments', 'Upload the file again before saving', 'FILE_NOT_USABLE');
    const alt = item.alt === undefined || item.alt === null ? '' : text(item.alt, 'attachments', { max: POST_LIMITS.altLength, allowEmpty: true }).trim();
    return { fileId: item.fileId, alt: alt || null };
  });
  if (new Set(items.map((item) => item.fileId)).size !== items.length) throw invalid('attachments', 'A file is attached twice', 'FILE_ALREADY_USED');
  return items;
}

/** An unfinished post: nothing is required yet, only the limits hold. */
export function parseDraft(input) {
  object(input, ['postType', 'title', 'body', 'tags', 'attachments']);
  const field = (value, name, max) => (value === undefined || value === null ? '' : text(value, name, { max, allowEmpty: true }));
  return Object.freeze({
    postType: input.postType === 'q_and_a' ? 'q_and_a' : 'discussion',
    title: field(input.title, 'title', 200),
    body: field(input.body, 'body', 5000),
    tags: parseTags(input.tags),
    attachments: parseAttachments(input.attachments),
  });
}

export function parseMemberReport(input) {
  object(input, ['reasonCategory', 'details']);
  if (typeof input.reasonCategory !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/u.test(input.reasonCategory)) throw invalid('reasonCategory', 'Choose a valid report reason category');
  const details = input.details === undefined || input.details === null ? '' : text(input.details, 'details', { max: 500, allowEmpty: true }).trim();
  return Object.freeze({ reasonCategory: input.reasonCategory, details: details || null });
}

export function parseMemberReportDecision(input) {
  object(input, ['decision', 'note']);
  if (!['resolved', 'dismissed'].includes(input.decision)) throw invalid('decision', 'Choose resolved or dismissed');
  return Object.freeze({ decision: input.decision, note: text(input.note, 'note', { max: 500 }) });
}

export function parseAppeal(input) {
  object(input, ['targetType', 'targetId', 'reason']);
  if (!['post', 'comment'].includes(input.targetType)) throw invalid('targetType', 'Choose a post or a comment');
  if (!/^[1-9]\d{0,19}$/u.test(String(input.targetId))) throw invalid('targetId', 'The content is invalid');
  return Object.freeze({ targetType: input.targetType, targetId: String(input.targetId), reason: text(input.reason, 'reason', { max: 500 }) });
}

export function parseAppealDecision(input) {
  object(input, ['decision', 'note']);
  if (!['upheld', 'overturned'].includes(input.decision)) throw invalid('decision', 'Choose upheld or overturned');
  return Object.freeze({ decision: input.decision, note: text(input.note, 'note', { max: 500 }) });
}

export function parseMemberReason(input) {
  object(input, ['reason']);
  return text(input.reason, 'reason', { max: 500 });
}

export function parseOwnerOfferDecision(input) {
  object(input, ['decision']);
  if (!['accept', 'decline', 'cancel'].includes(input.decision)) throw invalid('decision', 'Choose accept, decline or cancel');
  return input.decision;
}

export function parseMembershipDecision(input) {
  object(input, ['decision', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (!['approve', 'reject'].includes(input.decision)) throw invalid('decision', 'Membership decision must be approve or reject');
  return input.decision;
}

export function parseCharterGatedAction(input, allowed = []) {
  object(input, [...allowed, 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  return input;
}

export function parseModeratorRole(input) {
  object(input, ['roleCode', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (!['group_moderator', 'member'].includes(input.roleCode)) throw invalid('roleCode', 'Only Group Moderator grant or revoke is allowed');
  return input.roleCode;
}

export function parsePost(input) {
  object(input, ['postType', 'title', 'body', 'tags', 'attachments', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (!['discussion', 'q_and_a'].includes(input.postType)) throw invalid('postType', 'Choose Discussion or Q&A');
  return Object.freeze({
    postType: input.postType,
    title: text(input.title, 'title', { max: 200 }),
    body: text(input.body, 'body', { max: 5000 }),
    tags: parseTags(input.tags),
    attachments: parseAttachments(input.attachments),
  });
}

export function parseComment(input) {
  object(input, ['body', 'parentCommentId', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  if (input.parentCommentId !== undefined && input.parentCommentId !== null && !/^[1-9]\d{0,19}$/u.test(String(input.parentCommentId))) throw invalid('parentCommentId', 'Parent comment is invalid');
  return Object.freeze({ body: text(input.body, 'body', { max: 1500 }), parentCommentId: input.parentCommentId ?? null });
}

export function parseReaction(input) {
  object(input, ['reactionType', 'charterAcknowledged']);
  requireCharterAcknowledgement(input.charterAcknowledged);
  const mapped = REACTION_TYPES.get(input.reactionType);
  if (!mapped) throw invalid('reactionType', 'Only the four approved positive reactions are supported', 'INVALID_REACTION_TYPE');
  return mapped;
}

export function parseContentReport(input) {
  object(input, ['groupId', 'postId', 'commentId', 'reasonCategory', 'details']);
  if (typeof input.groupId !== 'string' || !/^[\x21-\x7e]{1,36}$/u.test(input.groupId)) throw invalid('groupId', 'Study group is required');
  const hasPost = input.postId !== undefined && input.postId !== null;
  const hasComment = input.commentId !== undefined && input.commentId !== null;
  if (hasPost === hasComment) throw invalid('target', 'Report exactly one post or comment');
  const targetId = hasPost ? input.postId : input.commentId;
  if (!/^[1-9]\d{0,19}$/u.test(String(targetId))) throw invalid(hasPost ? 'postId' : 'commentId', 'Report target is invalid');
  if (typeof input.reasonCategory !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/u.test(input.reasonCategory)) throw invalid('reasonCategory', 'Choose a valid report reason category');
  const details = input.details === undefined || input.details === null ? null : text(input.details, 'details', { max: 500, allowEmpty: true });
  return Object.freeze({ groupPublicId: input.groupId, targetType: hasPost ? 'post' : 'comment', targetId, reasonCategory: input.reasonCategory, details });
}

export function parseModerationAction(input) {
  object(input, ['action', 'moderatorReason']);
  if (!MODERATION_ACTIONS.has(input.action)) throw invalid('action', 'Choose a supported moderation action');
  return Object.freeze({ action: input.action, moderatorReason: text(input.moderatorReason, 'moderatorReason', { max: 500 }) });
}

export function parsePageSize(value, fallback = 20) {
  if (value === undefined) return fallback;
  if (!/^[1-9]\d{0,2}$/u.test(String(value))) throw invalid('limit', 'Page size must be an integer from 1 to 100');
  const parsed = Number(value);
  if (parsed > 100) throw invalid('limit', 'Page size must not exceed 100');
  return parsed;
}

export function parsePageOffset(value) {
  if (value === undefined) return 0;
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/u.test(value) || !Number.isSafeInteger(Number(value))) throw invalid('offset', 'Page offset must be a non-negative integer');
  return Number(value);
}
