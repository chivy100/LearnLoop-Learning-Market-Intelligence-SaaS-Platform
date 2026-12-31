import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/errors/app-error.js';
import { generateOpaqueRefreshToken, hashOpaqueTokenSha256 } from '../../shared/security/opaque-token.js';
import { createNotificationWriter } from '../notifications/notification.writer.js';
import { rejectAfterAuthorizedAudit } from '../trust-governance/authz-tx.js';
import { grantOrgRoles, loadLockedAssignmentContext, loadUnLockedActorContext } from '../trust-governance/org-assignment.service.js';
import { assertOrgAdminAssignableRoles } from '../trust-governance/permission-policy.js';
import { assertOrgRoleSet } from '../trust-governance/role-policy.js';
import { createTrustGovernanceRepository } from '../trust-governance/trust-governance.repository.js';
import { assertSeatFree } from './limits.js';
import { createOrganizationRepository } from './organization.repository.js';
import { invitationCreateSchema, invitationListSchema, invitationTokenSchema, notFound, parseOrganization } from './organization.schemas.js';

export const INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const fail = (statusCode, code, message) => new AppError({ statusCode, code, message });
const notUsable = () => fail(410, 'INVITATION_NOT_USABLE', 'This invitation can no longer be used');

const statusOf = (row) => (Number(row.lapsed) === 1 ? 'expired' : row.status);
const rolesOf = (row) => String(row.roles).split(',');
const toDto = (row) => ({
  invitationId: row.publicId,
  email: row.email,
  roles: rolesOf(row),
  status: statusOf(row),
  expiresAt: row.expiresAt,
  lastSentAt: row.lastSentAt,
  createdAt: row.createdAt,
});

export function createInvitationService({
  coordinator,
  dbGateway,
  mailer = null,
  logger = null,
  repository = createOrganizationRepository(),
  memberships = createTrustGovernanceRepository(),
  notifier = createNotificationWriter(),
  now = () => new Date(),
} = {}) {
  if (!coordinator?.runAuthorizedTransaction || !dbGateway?.withTransaction) throw new Error('createInvitationService requires the coordinator and DbGateway');

  const user = (authContext) => {
    if (!authContext?.userId) throw fail(401, 'UNAUTHORIZED', 'Authentication required');
    return authContext.userId;
  };

  /** Work done by an Org Admin of this organization, with the decision recorded. */
  function asOrgAdmin({ authContext, organizationPublicId, action, auditEvent = null, isMutation = true }) {
    const actorUserId = user(authContext);
    return coordinator.runAuthorizedTransaction({
      loadContext: (tx) => loadUnLockedActorContext(tx, { actorUserId, organizationPublicId }, memberships),
      authzCriteria: { expectedTokenVersion: authContext.tokenVersion, requiredOrgRoles: ['org_admin'], isMutation },
      action: async ({ tx, liveContext }) => {
        const organizationId = liveContext?.orgScope?.requestedOrgId;
        if (organizationId === null || organizationId === undefined) throw notFound();
        return action(tx, organizationId);
      },
      ...(auditEvent ? { auditEvent } : {}),
    });
  }

  /** The message goes out after the invitation is stored; the link is also handed to the admin once. */
  async function send(email, token, expiresAt) {
    if (!mailer?.sendInvitationEmail || mailer.mode === 'console_mock' || mailer.mode === 'disabled') return false;
    try {
      await mailer.sendInvitationEmail({ toEmail: email, oneTimeToken: token, expiresAt, redactedTokenPreview: '[REDACTED]' });
      return true;
    } catch (error) {
      logger?.warn?.('An invitation email was not delivered', { reason: /^[A-Z_]{1,40}$/u.test(error?.code ?? '') ? error.code : 'MAIL_UNKNOWN' });
      return false;
    }
  }

  const issue = () => {
    const token = generateOpaqueRefreshToken();
    const sentAt = now();
    return { token, tokenHash: hashOpaqueTokenSha256(token), sentAt, expiresAt: new Date(sentAt.getTime() + INVITATION_LIFETIME_MS) };
  };

  /** Whether the invited address already holds every offered role, or could not hold them together. */
  async function checkOffer(tx, organizationId, email, roles, actorUserId) {
    const targetUserId = await memberships.findActiveVerifiedUserIdByEmail(tx, email);
    if (targetUserId === null) return;
    if (String(targetUserId) === String(actorUserId)) throw fail(403, 'SELF_ASSIGNMENT_FORBIDDEN', 'You cannot invite yourself');
    const membership = await memberships.findOrgMembership(tx, organizationId, targetUserId);
    if (membership?.status !== 'active') return;
    const held = (await memberships.findActiveMembershipRoles(tx, membership.id)).map((row) => row.role_code);
    if (roles.every((role) => held.includes(role))) throw fail(409, 'DUPLICATE_MEMBERSHIP', 'The requested organization roles are already assigned');
    assertOrgRoleSet([...new Set([...held, ...roles])]);
  }

  return Object.freeze({
    async list({ authContext, organizationPublicId, query }) {
      const { limit, offset } = parseOrganization(invitationListSchema, query);
      return asOrgAdmin({
        authContext,
        organizationPublicId,
        isMutation: false,
        action: async (tx, organizationId) => {
          const { rows, total } = await repository.listInvitations(tx, { organizationId, limit, offset });
          return { items: rows.map(toDto), pagination: { limit, offset, total, hasMore: offset + rows.length < total } };
        },
      });
    },

    async create({ authContext, organizationPublicId, payload, requestId }) {
      const dto = parseOrganization(invitationCreateSchema, payload);
      const roles = assertOrgAdminAssignableRoles(dto.roles.map((role) => role.toLowerCase()));
      assertOrgRoleSet(roles);
      const issued = issue();
      const publicId = randomUUID();
      try {
        await asOrgAdmin({
          authContext,
          organizationPublicId,
          auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_INVITATION_CREATED', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success', reasonText: dto.reason, metadata: { roles: [...roles] } },
          action: async (tx, organizationId) => {
            await checkOffer(tx, organizationId, dto.email, roles, authContext.userId);
            const waiting = await repository.findPendingByEmail(tx, { organizationId, email: dto.email });
            if (waiting && statusOf(waiting) === 'pending') throw fail(409, 'INVITATION_PENDING', 'An invitation to this address is already waiting');
            if (waiting) await repository.decideInvitation(tx, { id: waiting.id, status: 'expired' });
            await assertSeatFree(tx, organizationId, { countInvitations: true });
            await repository.insertInvitation(tx, { publicId, organizationId, email: dto.email, roles: roles.join(','), tokenHash: issued.tokenHash, invitedByUserId: authContext.userId, expiresAt: issued.expiresAt, sentAt: issued.sentAt });
            return { statusCode: 201 };
          },
        });
      } catch (error) {
        if (error?.errno === 1062 || error?.code === 'ER_DUP_ENTRY') throw fail(409, 'INVITATION_PENDING', 'An invitation to this address is already waiting');
        throw error;
      }
      const emailSent = await send(dto.email, issued.token, issued.expiresAt);
      return { invitationId: publicId, expiresAt: issued.expiresAt.toISOString(), token: issued.token, emailSent };
    },

    async resend({ authContext, organizationPublicId, invitationId, requestId }) {
      const issued = issue();
      const invitation = await asOrgAdmin({
        authContext,
        organizationPublicId,
        auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_INVITATION_RESENT', targetType: 'org_invitation', targetRef: String(invitationId), outcome: 'success' },
        action: async (tx, organizationId) => {
          const found = await repository.findInvitation(tx, { organizationId, publicId: invitationId });
          if (!found) throw notFound();
          const status = statusOf(found);
          if (!['pending', 'expired'].includes(status)) throw fail(409, 'STATE_CONFLICT', 'Only a waiting or expired invitation can be sent again');
          await checkOffer(tx, organizationId, found.email, rolesOf(found), authContext.userId);
          if (status === 'expired') {
            const other = await repository.findPendingByEmail(tx, { organizationId, email: found.email });
            if (other && String(other.id) !== String(found.id)) throw fail(409, 'INVITATION_PENDING', 'An invitation to this address is already waiting');
            await assertSeatFree(tx, organizationId, { countInvitations: true });
          }
          await repository.renewInvitation(tx, { id: found.id, tokenHash: issued.tokenHash, invitedByUserId: authContext.userId, expiresAt: issued.expiresAt, sentAt: issued.sentAt });
          return { email: found.email };
        },
      });
      const emailSent = await send(invitation.email, issued.token, issued.expiresAt);
      return { invitationId, expiresAt: issued.expiresAt.toISOString(), token: issued.token, emailSent };
    },

    async revoke({ authContext, organizationPublicId, invitationId, requestId }) {
      await asOrgAdmin({
        authContext,
        organizationPublicId,
        auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_INVITATION_REVOKED', targetType: 'org_invitation', targetRef: String(invitationId), outcome: 'success' },
        action: async (tx, organizationId) => {
          const found = await repository.findInvitation(tx, { organizationId, publicId: invitationId });
          if (!found) throw notFound();
          if (!['pending', 'expired'].includes(found.status)) throw fail(409, 'STATE_CONFLICT', 'This invitation was already answered');
          await repository.decideInvitation(tx, { id: found.id, status: 'revoked' });
          return { statusCode: 200 };
        },
      });
      return { invitationId, status: 'revoked' };
    },

    /** What the signed-in person sees before answering. A code for another address shows nothing about it. */
    async preview({ authContext, payload }) {
      const userId = user(authContext);
      const { token } = parseOrganization(invitationTokenSchema, payload);
      return dbGateway.withConnection(async (tx) => {
        const found = await repository.findByTokenHash(tx, hashOpaqueTokenSha256(token));
        if (!found) throw notUsable();
        const [person] = await memberships.lockUsersByIds(tx, [userId], { includeEmail: true, lock: '' });
        if (!person || person.email_normalized !== found.email) return { emailMatches: false };
        const organization = await repository.findOrganization(tx, found.organizationId);
        const status = organization?.status === 'approved' ? statusOf(found) : 'unavailable';
        return { emailMatches: true, status, organizationName: organization?.name ?? null, roles: rolesOf(found), expiresAt: found.expiresAt };
      });
    },

    /** Accepting or declining. Everything the invitation relied on is checked again at this moment. */
    async respond({ authContext, payload, accept, requestId }) {
      const userId = user(authContext);
      const { token } = parseOrganization(invitationTokenSchema, payload);
      const tokenHash = hashOpaqueTokenSha256(token);
      const found = await dbGateway.withConnection(async (tx) => {
        const invitation = await repository.findByTokenHash(tx, tokenHash);
        if (!invitation) return null;
        const organization = await repository.findOrganization(tx, invitation.organizationId);
        return { invitation, organizationPublicId: organization.publicId };
      });
      if (!found) throw notUsable();
      const { organizationPublicId } = found;
      const inviterId = found.invitation.invitedByUserId;

      const outcome = await coordinator.runAuthorizedTransaction({
        loadContext: async (tx) => {
          const context = await loadUnLockedActorContext(tx, { actorUserId: userId, organizationPublicId }, memberships);
          return { ...context, orgScope: null };
        },
        authzCriteria: { expectedTokenVersion: authContext.tokenVersion, isMutation: true },
        lockAuthorizedResources: async ({ tx }) => {
          const inviter = await loadUnLockedActorContext(tx, { actorUserId: inviterId, organizationPublicId }, memberships);
          const locked = await loadLockedAssignmentContext(tx, { actorUserId: inviterId, organizationPublicId, initialContext: inviter, authorizedResources: { targetUserId: userId } }, memberships);
          const target = locked.assignmentTarget;
          const self = await loadUnLockedActorContext(tx, { actorUserId: userId, organizationPublicId }, memberships);
          return { user: self.user, orgScope: null, inviter: locked, target, invitation: await repository.findByTokenHash(tx, tokenHash, { lock: true }) };
        },
        action: async ({ tx, liveContext }) => {
          const { invitation, target, inviter } = liveContext;
          if (!invitation || !target?.user || target.user.email_normalized !== invitation.email) throw notUsable();
          if (statusOf(invitation) !== 'pending') throw notUsable();
          const organizationId = invitation.organizationId;
          const audit = { organizationId, targetType: 'org_invitation', targetRef: invitation.publicId };

          if (!accept) {
            await repository.decideInvitation(tx, { id: invitation.id, status: 'declined' });
            await notifier.notify(tx, { event: 'ORG_INVITATION_DECLINED', to: invitation.invitedByUserId, actorUserId: userId, organizationId });
            return { statusCode: 200, data: { status: 'declined' }, auditOverrides: { ...audit, actionCode: 'ORG_INVITATION_DECLINED' } };
          }

          if (target.user.status !== 'active' || !target.user.email_verified_at) throw notUsable();
          const organization = await repository.findOrganization(tx, organizationId);
          const inviterScope = inviter.orgScope;
          const inviterStillAdmin = inviter.user?.status === 'active' && inviterScope?.membership?.status === 'active' && inviterScope.membership.roles.includes('org_admin');
          if (organization?.status !== 'approved' || !inviterStillAdmin) {
            return rejectAfterAuthorizedAudit(notUsable(), { ...audit, outcome: 'denied', reasonText: 'The invitation no longer has what it relied on.' });
          }
          const roles = assertOrgAdminAssignableRoles(rolesOf(invitation));
          const { membership, membershipWasActive, activeRoles, rolesToActivate } = await grantOrgRoles(tx, {
            organizationId, actorUserId: invitation.invitedByUserId, targetUserId: userId, membership: target.membership, roleRows: target.roleRows, requestedRoles: roles,
          }, memberships);
          await repository.decideInvitation(tx, { id: invitation.id, status: 'accepted', acceptedByUserId: userId });
          await notifier.notify(tx, {
            event: 'ORG_INVITATION_ACCEPTED', to: invitation.invitedByUserId, actorUserId: userId, organizationId,
            params: { roles: membershipWasActive ? [...activeRoles, ...rolesToActivate] : [...roles] },
          });
          return {
            statusCode: 200,
            data: { status: 'accepted', organizationId: organizationPublicId },
            auditOverrides: { ...audit, actionCode: 'ORG_INVITATION_ACCEPTED', metadata: { membershipId: String(membership.id), rolesActivated: rolesToActivate } },
          };
        },
        auditEvent: { requestId: requestId ?? null, actionCode: accept ? 'ORG_INVITATION_ACCEPTED' : 'ORG_INVITATION_DECLINED', targetType: 'org_invitation', targetRef: found.invitation.publicId, outcome: 'success' },
      });
      return outcome.data;
    },
  });
}
