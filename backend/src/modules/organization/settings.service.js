import { AppError } from '../../shared/errors/app-error.js';
import { normalizeTokenVersionDecimal } from '../identity/jwt.service.js';
import { verifyTransactionalPasswordStepUp } from '../identity/transactional-password-step-up.js';
import { rejectAfterAuthorizedAudit } from '../trust-governance/authz-tx.js';
import { loadUnLockedActorContext } from '../trust-governance/org-assignment.service.js';
import { isAffiliated, recusalRequired } from '../trust-governance/role-policy.js';
import { createTrustGovernanceRepository } from '../trust-governance/trust-governance.repository.js';
import { createOrganizationRepository } from './organization.repository.js';
import { readOrganizationExport } from './organization-export.js';
import { createNotificationWriter } from '../notifications/notification.writer.js';
import { closeSchema, exportSchema, limitsSchema, notFound, parseOrganization, settingsSchema } from './organization.schemas.js';

const MB = 1024 * 1024;
const fail = (statusCode, code, message) => new AppError({ statusCode, code, message });

const limitsDto = (row) => ({
  seatLimit: row?.seatLimit === null || row?.seatLimit === undefined ? null : Number(row.seatLimit),
  storageLimitMb: row?.storageLimitBytes === null || row?.storageLimitBytes === undefined ? null : Math.round(Number(row.storageLimitBytes) / MB),
});

const profileDto = (organization) => ({
  organizationId: organization.publicId,
  name: organization.name,
  description: organization.description,
  contactEmail: organization.contactEmail,
  websiteUrl: organization.websiteUrl,
  logoFileId: organization.logoPublicId ?? null,
});

/** The organization's own page and settings, and the limits a Platform Admin sets for it. */
export function createOrganizationSettingsService({
  coordinator,
  dbGateway,
  fileService,
  repository = createOrganizationRepository(),
  memberships = createTrustGovernanceRepository(),
  verifyStepUp = verifyTransactionalPasswordStepUp,
  notifier = createNotificationWriter(),
} = {}) {
  if (!coordinator?.runAuthorizedTransaction || !dbGateway?.withConnection || !fileService) throw new Error('createOrganizationSettingsService requires the coordinator, DbGateway and files');

  function inOrganization({ authContext, organizationPublicId, adminOnly = true, isMutation = false, action, auditEvent = null }) {
    if (!authContext?.userId) throw fail(401, 'UNAUTHORIZED', 'Authentication required');
    return coordinator.runAuthorizedTransaction({
      loadContext: (tx) => loadUnLockedActorContext(tx, { actorUserId: authContext.userId, organizationPublicId }, memberships),
      authzCriteria: { expectedTokenVersion: authContext.tokenVersion, ...(adminOnly ? { requiredOrgRoles: ['org_admin'] } : { requiredOrgRoles: ['learner', 'instructor', 'mentor', 'employer', 'org_admin'] }), isMutation },
      action: async ({ tx, liveContext }) => {
        const organizationId = liveContext?.orgScope?.requestedOrgId;
        if (organizationId === null || organizationId === undefined) throw notFound();
        return action(tx, organizationId);
      },
      ...(auditEvent ? { auditEvent } : {}),
    });
  }

  async function platformAdmin(tx, userId, { lock = null } = {}) {
    const row = await memberships.findUserWithPublicIdById(tx, userId, { lock });
    if (!row) return null;
    const roles = await memberships.findActivePlatformRoles(tx, row.id, { lock });
    return { id: row.id, publicId: row.public_id, status: row.status, tokenVersion: normalizeTokenVersionDecimal(row.token_version), platformRoles: roles.map((role) => role.role_code) };
  }

  const requirePassword = async (tx, userId, password) => {
    if (await verifyStepUp({ tx, userId, password }) !== true) throw fail(401, 'STEP_UP_REQUIRED', 'Password confirmation is required');
  };

  const platform = ({ authContext, organizationPublicId, isMutation, action, auditEvent = null }) => {
    if (!authContext?.userId) throw fail(401, 'UNAUTHORIZED', 'Authentication required');
    return coordinator.runAuthorizedTransaction({
      loadContext: async (tx) => ({ user: await platformAdmin(tx, authContext.userId), orgScope: null }),
      authzCriteria: { expectedTokenVersion: authContext.tokenVersion, requiredPlatformRoles: ['platform_admin'], isMutation },
      action: async ({ tx, liveContext }) => {
        const organization = await memberships.findOrganizationByPublicId(tx, organizationPublicId);
        if (!organization) throw notFound();
        return action(tx, organization.id, liveContext.user);
      },
      ...(auditEvent ? { auditEvent } : {}),
    });
  };

  async function readUsage(tx, organizationId) {
    const [used, limits] = [await repository.usage(tx, organizationId), limitsDto(await repository.findLimits(tx, organizationId))];
    return {
      seats: { used: used.members, invited: used.invitations, limit: limits.seatLimit },
      storage: { usedBytes: used.storageBytes, limitBytes: limits.storageLimitMb === null ? null : limits.storageLimitMb * MB },
    };
  }

  return Object.freeze({
    /** Every active member sees the organization's name, logo and contact details. */
    profile: ({ authContext, organizationPublicId }) => inOrganization({
      authContext,
      organizationPublicId,
      adminOnly: false,
      action: async (tx, organizationId) => profileDto(await repository.findOrganization(tx, organizationId)),
    }),

    usage: ({ authContext, organizationPublicId }) => inOrganization({ authContext, organizationPublicId, action: readUsage }),

    async update({ authContext, organizationPublicId, payload, requestId }) {
      const dto = parseOrganization(settingsSchema, payload);
      await inOrganization({
        authContext,
        organizationPublicId,
        isMutation: true,
        auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_SETTINGS_UPDATED', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success' },
        action: async (tx, organizationId) => {
          await repository.updateSettings(tx, { organizationId, ...dto });
          return { statusCode: 200 };
        },
      });
      return this.profile({ authContext, organizationPublicId });
    },

    /** Stores the new logo and retires the old one. `upload` is null to remove the logo. */
    async setLogo({ authContext, organizationPublicId, upload, requestId }) {
      // Permission first, so nothing is stored for someone who may not change the logo.
      const organizationId = await inOrganization({ authContext, organizationPublicId, isMutation: true, action: async (_tx, id) => id });
      const stored = upload ? await fileService.upload({ authContext, purpose: 'org_logo', organizationId, ...upload }) : null;
      await inOrganization({
        authContext,
        organizationPublicId,
        isMutation: true,
        auditEvent: { requestId: requestId ?? null, actionCode: stored ? 'ORG_LOGO_CHANGED' : 'ORG_LOGO_REMOVED', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success' },
        action: async (tx) => {
          const organization = await repository.findOrganization(tx, organizationId, { lock: true });
          const file = stored ? await fileService.attach(tx, { fileId: stored.fileId, ownerUserId: authContext.userId, purpose: 'org_logo', field: 'file' }) : null;
          await repository.setLogo(tx, { organizationId, fileId: file?.id ?? null });
          if (organization.logoFileId) await fileService.markDeleted(tx, organization.logoFileId);
          return { statusCode: 200 };
        },
      });
      return this.profile({ authContext, organizationPublicId });
    },

    /** Everything the organization owns, in one file. Each download is recorded. */
    async export({ authContext, organizationPublicId, payload, requestId }) {
      const dto = parseOrganization(exportSchema, payload);
      let data;
      await inOrganization({
        authContext,
        organizationPublicId,
        isMutation: true,
        auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_DATA_EXPORTED', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success' },
        action: async (tx, organizationId) => {
          await requirePassword(tx, authContext.userId, dto.stepUpPassword);
          const { logoFileId: _logo, ...organization } = profileDto(await repository.findOrganization(tx, organizationId));
          data = { exportedAt: new Date().toISOString(), organization, ...await readOrganizationExport(tx, organizationId) };
          return { statusCode: 200 };
        },
      });
      return data;
    },

    /** Nobody can open the organization afterwards. A Platform Admin can reopen it until its data is erased. */
    async close({ authContext, organizationPublicId, payload, requestId }) {
      const dto = parseOrganization(closeSchema, payload);
      await inOrganization({
        authContext,
        organizationPublicId,
        isMutation: true,
        auditEvent: { requestId: requestId ?? null, actionCode: 'ORG_CLOSED', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success', reasonText: dto.reason },
        action: async (tx, organizationId) => {
          const organization = await repository.findOrganization(tx, organizationId, { lock: true });
          if (organization.status !== 'approved') throw fail(409, 'STATE_CONFLICT', 'The organization is not open');
          if (organization.name !== dto.confirmName) throw new AppError({ statusCode: 422, code: 'ORG_NAME_MISMATCH', message: 'Type the exact name of the organization' });
          await requirePassword(tx, authContext.userId, dto.stepUpPassword);
          const members = await repository.close(tx, { organizationId, userId: authContext.userId, reason: dto.reason });
          await notifier.notify(tx, { event: 'ORG_CLOSED', to: members, actorUserId: authContext.userId, organizationId });
          return { statusCode: 200 };
        },
      });
      return { organizationId: organizationPublicId, status: 'closed' };
    },

    /** The logo opens for members of its organization. */
    async mayOpenLogo(tx, { viewerUserId, file }) {
      return repository.isActiveMember(tx, { organizationId: file.organizationId, userId: viewerUserId });
    },

    limits: ({ authContext, organizationPublicId }) => platform({
      authContext,
      organizationPublicId,
      isMutation: false,
      action: async (tx, organizationId) => ({ ...limitsDto(await repository.findLimits(tx, organizationId)), usage: await readUsage(tx, organizationId) }),
    }),

    async setLimits({ authContext, organizationPublicId, payload, requestId }) {
      const dto = parseOrganization(limitsSchema, payload);
      await platform({
        authContext,
        organizationPublicId,
        isMutation: true,
        auditEvent: { requestId: requestId ?? null, actionCode: 'PLATFORM_ORG_LIMITS_SET', targetType: 'organization', targetRef: organizationPublicId, outcome: 'success', reasonText: dto.reason },
        action: async (tx, organizationId, actor) => {
          await requirePassword(tx, actor.id, dto.stepUpPassword);
          if (await isAffiliated(tx, { organizationId, userId: actor.id }, memberships)) {
            return rejectAfterAuthorizedAudit(recusalRequired('You belong to this organization, so another Platform Admin has to decide'), {
              outcome: 'denied', organizationId, targetType: 'organization', reasonText: 'Recused: the actor is a member of the organization.',
            });
          }
          await repository.saveLimits(tx, { organizationId, seatLimit: dto.seatLimit, storageLimitBytes: dto.storageLimitMb === null ? null : dto.storageLimitMb * MB, actorUserId: actor.id });
          return { statusCode: 200, auditOverrides: { organizationId, metadata: { seatLimit: dto.seatLimit, storageLimitMb: dto.storageLimitMb } } };
        },
      });
      return this.limits({ authContext, organizationPublicId });
    },
  });
}
