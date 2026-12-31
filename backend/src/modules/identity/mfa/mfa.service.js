import { createHash } from 'node:crypto';
import { AppError } from '../../../shared/errors/app-error.js';
import { generateOpaqueRefreshToken, hashOpaqueTokenSha256 } from '../../../shared/security/opaque-token.js';
import { createNotificationWriter } from '../../notifications/notification.writer.js';
import { verifyTransactionalPasswordStepUp } from '../transactional-password-step-up.js';
import { createMfaRepository } from './mfa.repository.js';
import { enrollmentUri, matchCode, newMfaSecret, newRecoveryCode, normalizeRecoveryCode, toBase32 } from './totp.js';

export const CHALLENGE_SECONDS = 300;
export const MAX_CHALLENGE_FAILURES = 5;
export const RECOVERY_CODE_COUNT = 10;
export const MAX_FAILURES_PER_HOUR = 10;

const hashRecoveryCode = (code) => createHash('sha256').update(normalizeRecoveryCode(code)).digest();
const wrongCode = () => new AppError({ statusCode: 401, code: 'MFA_CODE_INVALID', message: 'The code is not valid', details: [{ field: 'code', issue: 'MFA_CODE_INVALID', message: 'The code is not valid' }] });
const conflict = (code, message) => new AppError({ statusCode: 409, code, message });
const signInAgain = () => new AppError({ statusCode: 401, code: 'MFA_CHALLENGE_EXPIRED', message: 'Sign in again' });

export function createMfaService({ dbGateway, auditWriter, secretBox, enforcement = 'optional', repository = createMfaRepository(), notifier = createNotificationWriter(), verifyPassword = verifyTransactionalPasswordStepUp, now = () => new Date() }) {
  const audit = (tx, { requestId, userId, publicId, actionCode, outcome = 'success', metadata = {} }) => auditWriter.record({
    tx, requestId, actorUserId: userId, actionCode, targetType: 'user', targetRef: publicId, outcome, metadata,
  });
  const requireUser = (authContext) => {
    if (!authContext?.userId) throw new AppError({ statusCode: 401, code: 'UNAUTHORIZED', message: 'Authentication required' });
    return authContext.userId;
  };

  /** True when the code from the app, or an unused recovery code, is right. Both work only once. */
  async function acceptCode(tx, { userId, factor, code }) {
    const step = matchCode({ secret: secretBox.open(factor.sealed, userId), code: String(code).trim(), date: now(), lastUsedStep: factor.lastUsedStep });
    if (step !== null) {
      await repository.markStepUsed(tx, factor.id, step);
      return 'app';
    }
    return normalizeRecoveryCode(code).length === 10 && await repository.useRecoveryCode(tx, userId, hashRecoveryCode(code)) ? 'recovery' : null;
  }

  async function issueRecoveryCodes(tx, userId) {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newRecoveryCode);
    await repository.replaceRecoveryCodes(tx, userId, codes.map(hashRecoveryCode));
    return codes;
  }

  async function withOwner(authContext, action) {
    const userId = requireUser(authContext);
    return dbGateway.withTransaction(async (tx) => {
      const user = await repository.lockUser(tx, userId);
      if (user?.status !== 'active') throw new AppError({ statusCode: 403, code: 'FORBIDDEN', message: 'Account is not active' });
      return action(tx, user, await repository.findFactor(tx, userId, { lock: true }));
    });
  }

  return Object.freeze({
    enforcement,

    async status({ authContext }) {
      const userId = requireUser(authContext);
      return dbGateway.withConnection(async (tx) => {
        const factor = await repository.findFactor(tx, userId);
        const enabled = factor?.status === 'active';
        return {
          enabled,
          enabledAt: enabled ? new Date(factor.confirmedAt).toISOString() : null,
          recoveryCodesLeft: enabled ? await repository.countRecoveryCodes(tx, userId) : 0,
          required: enforcement === 'required' && await repository.holdsPlatformRole(tx, userId),
        };
      });
    },

    /** Called after the password was right. Returns null when the account has no second step. */
    async beginLogin({ userId, tokenVersion }) {
      return dbGateway.withTransaction(async (tx) => {
        const factor = await repository.findFactor(tx, userId);
        if (factor?.status !== 'active') return null;
        // Someone who knows the password still cannot try codes without end by signing in again.
        if (await repository.recentFailures(tx, userId) >= MAX_FAILURES_PER_HOUR) {
          throw new AppError({ statusCode: 429, code: 'RATE_LIMIT_EXCEEDED', message: 'Too many wrong codes; please retry later', headers: { 'Retry-After': '3600' } });
        }
        const challengeToken = generateOpaqueRefreshToken();
        await repository.insertChallenge(tx, {
          userId, tokenVersion, tokenHash: hashOpaqueTokenSha256(challengeToken),
          expiresAt: new Date(now().getTime() + CHALLENGE_SECONDS * 1000).toISOString().slice(0, 23).replace('T', ' '),
        });
        return { mfaRequired: true, challengeToken, expiresIn: CHALLENGE_SECONDS };
      });
    },

    /** Checks the code for an unfinished sign-in and says whose it is. A wrong code is counted and recorded. */
    async finishLogin({ challengeToken, code, requestId }) {
      const tokenHash = hashOpaqueTokenSha256(challengeToken);
      const outcome = await dbGateway.withTransaction(async (tx) => {
        const seen = await repository.findChallenge(tx, tokenHash);
        if (!seen) return { error: signInAgain() };
        const user = await repository.lockUser(tx, seen.userId);
        const challenge = await repository.findChallenge(tx, tokenHash, { lock: true });
        const factor = await repository.findFactor(tx, seen.userId, { lock: true });
        const usable = challenge && Number(challenge.usable) === 1 && Number(challenge.failedAttempts) < MAX_CHALLENGE_FAILURES
          && user?.status === 'active' && String(user.tokenVersion) === String(challenge.tokenVersion) && factor?.status === 'active';
        if (!usable) return { error: signInAgain() };
        const method = await acceptCode(tx, { userId: user.id, factor, code });
        if (!method) {
          await repository.countFailure(tx, challenge.id);
          await audit(tx, { requestId, userId: null, publicId: user.publicId, actionCode: 'AUTH_LOGIN_FAILED', outcome: 'failed', metadata: { reasonCode: 'second_step_refused' } });
          return { error: Number(challenge.failedAttempts) + 1 >= MAX_CHALLENGE_FAILURES ? signInAgain() : wrongCode() };
        }
        await repository.consumeChallenge(tx, challenge.id);
        await repository.clearFailures(tx, user.id);
        if (method === 'recovery') {
          await audit(tx, { requestId, userId: user.id, publicId: user.publicId, actionCode: 'AUTH_MFA_RECOVERY_USED' });
          await notifier.notify(tx, { event: 'ACCOUNT_MFA_CHANGED', to: user.id, params: { status: 'recovery_used' } });
        }
        return { userId: user.id };
      });
      // Thrown only now, so that the failed attempt stays counted.
      if (outcome.error) throw outcome.error;
      return outcome;
    },

    async startSetup({ authContext, password }) {
      return withOwner(authContext, async (tx, user, factor) => {
        await verifyPassword({ tx, userId: user.id, password });
        if (factor?.status === 'active') throw conflict('MFA_ALREADY_ENABLED', 'Two-step sign-in is already on');
        const secret = newMfaSecret();
        await repository.savePending(tx, user.id, secretBox.seal(secret, user.id));
        return { setupKey: toBase32(secret), otpauthUri: enrollmentUri({ secret, account: user.email }) };
      });
    },

    async confirmSetup({ authContext, code, requestId }) {
      return withOwner(authContext, async (tx, user, factor) => {
        if (factor?.status === 'active') throw conflict('MFA_ALREADY_ENABLED', 'Two-step sign-in is already on');
        if (!factor) throw conflict('MFA_SETUP_NOT_STARTED', 'Start the setup again');
        const step = matchCode({ secret: secretBox.open(factor.sealed, user.id), code, date: now() });
        if (step === null) throw wrongCode();
        await repository.activate(tx, factor.id, step);
        const recoveryCodes = await issueRecoveryCodes(tx, user.id);
        await audit(tx, { requestId, userId: user.id, publicId: user.publicId, actionCode: 'AUTH_MFA_ENABLED' });
        await notifier.notify(tx, { event: 'ACCOUNT_MFA_CHANGED', to: user.id, params: { status: 'enabled' } });
        return { enabled: true, recoveryCodes };
      });
    },

    async disable({ authContext, password, code, requestId }) {
      return withOwner(authContext, async (tx, user, factor) => {
        if (factor?.status !== 'active') throw conflict('MFA_NOT_ENABLED', 'Two-step sign-in is not on');
        if (enforcement === 'required' && await repository.holdsPlatformRole(tx, user.id)) throw conflict('MFA_REQUIRED_FOR_ROLE', 'Your role needs two-step sign-in');
        await verifyPassword({ tx, userId: user.id, password });
        if (!await acceptCode(tx, { userId: user.id, factor, code })) throw wrongCode();
        await repository.removeAll(tx, user.id);
        await audit(tx, { requestId, userId: user.id, publicId: user.publicId, actionCode: 'AUTH_MFA_DISABLED' });
        await notifier.notify(tx, { event: 'ACCOUNT_MFA_CHANGED', to: user.id, params: { status: 'disabled' } });
        return { enabled: false };
      });
    },

    async renewRecoveryCodes({ authContext, password, requestId }) {
      return withOwner(authContext, async (tx, user, factor) => {
        if (factor?.status !== 'active') throw conflict('MFA_NOT_ENABLED', 'Two-step sign-in is not on');
        await verifyPassword({ tx, userId: user.id, password });
        const recoveryCodes = await issueRecoveryCodes(tx, user.id);
        await audit(tx, { requestId, userId: user.id, publicId: user.publicId, actionCode: 'AUTH_MFA_RECOVERY_RENEWED' });
        return { recoveryCodes };
      });
    },
  });
}

/** Turns the second step off for someone who lost their device. The caller has checked who asks and why. */
export async function removeSecondStep(tx, { userId, repository = createMfaRepository() }) {
  return repository.removeAll(tx, userId);
}
