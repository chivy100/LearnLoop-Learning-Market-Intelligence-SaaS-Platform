import { AppError } from '../../shared/errors/app-error.js';
import { normalizeTokenVersionDecimal } from '../identity/jwt.service.js';
import { createGrowthRepository } from './growth.repository.js';
import { parseSkillCheckSubmitBody } from './growth.schemas.js';
import { createLibraryRepository } from '../assessment/library.repository.js';
import { autoPoints, summarize } from '../assessment/assessment.rules.js';

export const SKILL_CHECK_DISCLAIMER =
  'Tự đánh giá kỹ năng chỉ mang tính tham khảo, không phải là chứng chỉ hoặc văn bằng chuyên môn.';

const IDEMPOTENCY_KEY_REGEX = /^[\x21-\x7E]{1,128}$/u;
const CHECK_ID_REGEX = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const POSITIVE_ID_REGEX = /^[1-9]\d{0,19}$/u;

function unauthorized() {
  return new AppError({ statusCode: 401, code: 'UNAUTHORIZED', message: 'Authentication is required' });
}
function notFound(message = 'Skill check resource was not found') {
  return new AppError({ statusCode: 404, code: 'RESOURCE_NOT_FOUND', message });
}
function requireOwner(authContext) {
  if (!Number.isSafeInteger(authContext?.userId) || authContext.userId < 1) throw unauthorized();
  return authContext.userId;
}
function parsePositiveId(value) {
  if (typeof value !== 'string' || !POSITIVE_ID_REGEX.test(value)) throw notFound();
  return value;
}
function parseIdempotencyKey(value) {
  if (typeof value !== 'string' || !IDEMPOTENCY_KEY_REGEX.test(value.trim())) {
    throw new AppError({
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'A valid Idempotency-Key header is required',
      details: [{ field: 'Idempotency-Key', issue: 'INVALID_IDEMPOTENCY_KEY', message: 'Provide 1 to 128 visible ASCII characters.' }],
    });
  }
  return value.trim();
}
function assertActiveUser(userRow, expectedTokenVersion) {
  if (!userRow) throw unauthorized();
  if (userRow.status === 'pending_verification') {
    throw new AppError({ statusCode: 403, code: 'ACCOUNT_PENDING_VERIFICATION', message: 'Account email verification is pending' });
  }
  if (userRow.status === 'suspended') {
    throw new AppError({ statusCode: 403, code: 'ACCOUNT_SUSPENDED', message: 'Account is suspended' });
  }
  if (userRow.status === 'disabled_pseudonymized') {
    throw new AppError({ statusCode: 401, code: 'SESSION_REVOKED', message: 'Account is closed' });
  }
  if (userRow.status !== 'active') {
    throw new AppError({ statusCode: 403, code: 'FORBIDDEN', message: 'Account is not active' });
  }
  if (
    expectedTokenVersion !== undefined &&
    normalizeTokenVersionDecimal(userRow.token_version) !== normalizeTokenVersionDecimal(expectedTokenVersion)
  ) {
    throw new AppError({ statusCode: 401, code: 'TOKEN_VERSION_STALE', message: 'Session token version is stale' });
  }
}
/** A practice quiz as a learner sees it: no answers, no explanations. */
function toLearnerCheck(check) {
  return {
    code: check.publicId,
    version: String(check.versionNo),
    canonicalSkillCode: check.skillCode,
    title: check.title,
    passingScorePct: check.content.passPct,
    questionCount: check.content.items.length,
    questions: check.content.items.map((item) => ({ id: item.id, prompt: item.prompt, options: item.options.map((option) => ({ id: option.id, label: option.text })) })),
    disclaimer: SKILL_CHECK_DISCLAIMER,
  };
}
function gradeAttempt({ content }, answers) {
  const refuse = (message, issue) => { throw new AppError({ statusCode: 422, code: 'VALIDATION_ERROR', message, details: [{ field: 'answers', issue, message }] }); };
  const chosen = new Map(answers.map((answer) => [answer.questionId, answer.optionId]));
  for (const [questionId, optionId] of chosen) {
    const item = content.items.find((candidate) => candidate.id === questionId);
    if (!item) refuse('Answer references an unknown question', 'UNKNOWN_QUESTION');
    if (!item.options.some((option) => option.id === optionId)) refuse('Answer references an unknown option', 'UNKNOWN_OPTION');
  }
  if (chosen.size !== content.items.length) refuse('Answer every question before submitting the skill check', 'MISSING_ANSWERS');
  const points = content.items.map((item) => autoPoints(item, chosen.get(item.id)));
  const { scorePct, passed } = summarize(content, points);
  const wrong = content.items.filter((_item, index) => points[index] === 0);
  return { scorePct: Math.round(scorePct), passed, passingScorePct: content.passPct, correctCount: content.items.length - wrong.length, totalQuestions: content.items.length, reviewGuidance: wrong.map((item) => item.explanation).filter(Boolean), answers: Object.fromEntries(chosen) };
}
function mapAttempt(row) {
  return {
    id: String(row.id),
    userSkillId: row.user_skill_id !== undefined ? String(row.user_skill_id) : undefined,
    skillCheckCode: row.skill_check_code,
    skillCheckVersion: row.skill_check_version,
    scorePct: Number(row.score_pct),
    passed: Boolean(row.passed),
    submittedAt: row.submitted_at,
  };
}

export function createSkillCheckService({
  dbGateway,
  library = createLibraryRepository(),
  repository = createGrowthRepository(),
  now = () => new Date(),
} = {}) {
  if (typeof dbGateway?.withTransaction !== 'function') {
    throw new Error('createSkillCheckService requires a transactional dbGateway');
  }

  return Object.freeze({
    async getSkillCheck({ authContext, userSkillId: rawUserSkillId }) {
      const ownerUserId = requireOwner(authContext);
      const userSkillId = parsePositiveId(rawUserSkillId);
      return dbGateway.withTransaction(async (tx) => {
        const user = await repository.findUserAuthById(tx, ownerUserId);
        assertActiveUser(user, authContext.tokenVersion);

        const skill = await repository.findSkillCheckUserSkill(tx, userSkillId, ownerUserId);
        if (!skill) throw notFound('Skill was not found');

        const check = await library.findPracticeVersion(tx, { skillCode: skill.skill_code });
        const attemptRows = await repository.listSkillCheckAttempts(tx, ownerUserId, userSkillId);

        return {
          userSkill: {
            id: String(skill.id),
            canonicalSkillId: String(skill.canonical_skill_id),
            skillCode: skill.skill_code,
            skillName: skill.skill_name,
            proficiencyLevel: skill.proficiency_level,
            verificationStatus: skill.verification_status,
            lastAssessedAt: skill.last_assessed_at,
          },
          check: check ? toLearnerCheck(check) : null,
          attempts: attemptRows.map(mapAttempt),
          disclaimer: SKILL_CHECK_DISCLAIMER,
        };
      });
    },

    async submitSkillCheckAttempt({ authContext, checkCode, payload, idempotencyKey: rawKey }) {
      const ownerUserId = requireOwner(authContext);
      const idempotencyKey = parseIdempotencyKey(rawKey);
      const dto = parseSkillCheckSubmitBody(payload);
      if (!CHECK_ID_REGEX.test(String(checkCode))) throw notFound('Skill check was not found');

      return dbGateway.withTransaction(async (tx) => {
        const user = await repository.lockUserAuthByIdForShare(tx, ownerUserId);
        assertActiveUser(user, authContext.tokenVersion);

        const existing = await repository.lockSkillCheckAttemptByIdempotencyKey(tx, ownerUserId, idempotencyKey);
        if (existing) {
          if (
            String(existing.user_skill_id) !== String(dto.userSkillId) ||
            existing.skill_check_code !== checkCode
          ) {
            throw new AppError({
              statusCode: 409,
              code: 'IDEMPOTENCY_CONFLICT',
              message: 'This Idempotency-Key was already used for a different skill check submission',
            });
          }
          const skillState = await repository.findUserSkillVerificationStatus(tx, dto.userSkillId, ownerUserId);
          return {
            replayed: true,
            attempt: mapAttempt(existing),
            userSkill: {
              id: dto.userSkillId,
              verificationStatus: skillState?.verification_status ?? null,
            },
            disclaimer: SKILL_CHECK_DISCLAIMER,
          };
        }

        const check = await library.findPracticeVersion(tx, { publicId: checkCode });
        if (!check) throw notFound('Skill check was not found');
        const skill = await repository.lockUserSkillWithCode(tx, dto.userSkillId, ownerUserId);
        if (!skill) throw notFound('Skill was not found');
        if (skill.archived_at) throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Restore this archived skill before changing it' });

        if (check.skillCode !== skill.skill_code) {
          throw new AppError({
            statusCode: 422,
            code: 'VALIDATION_ERROR',
            message: 'Selected skill check does not match the specified user skill',
          });
        }

        const graded = gradeAttempt(check, dto.answers);
        const insertId = await repository.insertSkillCheckAttempt(tx, {
          ownerUserId,
          userSkillId: dto.userSkillId,
          skillCheckCode: check.publicId,
          skillCheckVersion: String(check.versionNo),
          idempotencyKey,
          scorePct: graded.scorePct,
          passed: graded.passed,
          answers: graded.answers,
        });

        // Practice never changes the status of a skill: anybody can repeat a quiz until it passes.
        return {
          replayed: false,
          attempt: {
            id: String(insertId),
            userSkillId: dto.userSkillId,
            skillCheckCode: check.publicId,
            skillCheckVersion: String(check.versionNo),
            scorePct: graded.scorePct,
            passed: graded.passed,
            submittedAt: now().toISOString(),
          },
          userSkill: {
            id: dto.userSkillId,
            verificationStatus: skill.verification_status,
          },
          passingScorePct: graded.passingScorePct,
          correctCount: graded.correctCount,
          totalQuestions: graded.totalQuestions,
          reviewGuidance: graded.reviewGuidance,
          disclaimer: SKILL_CHECK_DISCLAIMER,
        };
      });
    },
  });
}
