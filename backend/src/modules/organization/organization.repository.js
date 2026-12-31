const INVITATION = `i.id, i.public_id AS publicId, i.organization_id AS organizationId, i.email_normalized AS email, i.roles,
  i.status, i.invited_by_user_id AS invitedByUserId, i.expires_at AS expiresAt, i.last_sent_at AS lastSentAt,
  i.decided_at AS decidedAt, i.created_at AS createdAt, (i.status = 'pending' AND i.expires_at <= UTC_TIMESTAMP(3)) AS lapsed`;

export function createOrganizationRepository() {
  return Object.freeze({
    async findOrganization(tx, organizationId, { lock = false } = {}) {
      const [rows] = await tx.execute(
        `SELECT o.id, o.public_id AS publicId, o.name, o.description, o.status, o.contact_email AS contactEmail, o.website_url AS websiteUrl,
                o.logo_file_id AS logoFileId, f.public_id AS logoPublicId
           FROM organizations o LEFT JOIN stored_files f ON f.id = o.logo_file_id AND f.deleted_at IS NULL
          WHERE o.id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
        [organizationId],
      );
      return rows[0] ?? null;
    },
    async updateSettings(tx, { organizationId, description, contactEmail, websiteUrl }) {
      await tx.execute(
        'UPDATE organizations SET description = ?, contact_email = ?, website_url = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?',
        [description, contactEmail, websiteUrl, organizationId],
      );
    },
    async setLogo(tx, { organizationId, fileId }) {
      await tx.execute('UPDATE organizations SET logo_file_id = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [fileId, organizationId]);
    },
    /** Waiting invitations end with the organization; people keep their membership in case it is reopened. */
    async close(tx, { organizationId, userId, reason }) {
      await tx.execute(
        "UPDATE organizations SET status = 'closed', closed_at = UTC_TIMESTAMP(3), closed_by_user_id = ?, close_reason = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?",
        [userId, reason, organizationId],
      );
      await tx.execute("UPDATE org_invitations SET status = 'revoked', decided_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE organization_id = ? AND status = 'pending'", [organizationId]);
      const [rows] = await tx.execute("SELECT user_id AS userId FROM org_memberships WHERE organization_id = ? AND status = 'active'", [organizationId]);
      return rows.map((row) => row.userId);
    },
    async isActiveMember(tx, { organizationId, userId }) {
      const [rows] = await tx.execute("SELECT 1 AS found FROM org_memberships WHERE organization_id = ? AND user_id = ? AND status = 'active' LIMIT 1", [organizationId, userId]);
      return rows.length > 0;
    },

    async findLimits(tx, organizationId) {
      const [rows] = await tx.execute('SELECT seat_limit AS seatLimit, storage_limit_bytes AS storageLimitBytes FROM organization_limits WHERE organization_id = ? LIMIT 1', [organizationId]);
      return rows[0] ?? null;
    },
    async saveLimits(tx, { organizationId, seatLimit, storageLimitBytes, actorUserId }) {
      await tx.execute(
        `INSERT INTO organization_limits (organization_id, seat_limit, storage_limit_bytes, updated_by_user_id) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE seat_limit = VALUES(seat_limit), storage_limit_bytes = VALUES(storage_limit_bytes),
           updated_by_user_id = VALUES(updated_by_user_id), updated_at = UTC_TIMESTAMP(3)`,
        [organizationId, seatLimit, storageLimitBytes, actorUserId],
      );
    },
    async usage(tx, organizationId) {
      const [rows] = await tx.execute(
        `SELECT (SELECT COUNT(*) FROM org_memberships WHERE organization_id = ? AND status = 'active') AS members,
                (SELECT COUNT(*) FROM org_invitations WHERE organization_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP(3)) AS invitations,
                (SELECT COALESCE(SUM(byte_size), 0) FROM stored_files WHERE organization_id = ? AND deleted_at IS NULL) AS storageBytes`,
        [organizationId, organizationId, organizationId],
      );
      return { members: Number(rows[0].members), invitations: Number(rows[0].invitations), storageBytes: Number(rows[0].storageBytes) };
    },

    async listInvitations(tx, { organizationId, limit, offset }) {
      const [counts] = await tx.execute('SELECT COUNT(*) AS total FROM org_invitations WHERE organization_id = ?', [organizationId]);
      const [rows] = await tx.execute(
        `SELECT ${INVITATION} FROM org_invitations i WHERE i.organization_id = ?
          ORDER BY (i.status = 'pending' AND i.expires_at > UTC_TIMESTAMP(3)) DESC, i.id DESC LIMIT ${Number(limit)} OFFSET ${Number(offset)}`,
        [organizationId],
      );
      return { rows, total: Number(counts[0].total) };
    },
    async findInvitation(tx, { organizationId, publicId }) {
      const [rows] = await tx.execute(`SELECT ${INVITATION} FROM org_invitations i WHERE i.organization_id = ? AND i.public_id = ? LIMIT 1 FOR UPDATE`, [organizationId, publicId]);
      return rows[0] ?? null;
    },
    async findByTokenHash(tx, tokenHash, { lock = false } = {}) {
      const [rows] = await tx.execute(`SELECT ${INVITATION} FROM org_invitations i WHERE i.token_hash = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [tokenHash]);
      return rows[0] ?? null;
    },
    async findPendingByEmail(tx, { organizationId, email }) {
      const [rows] = await tx.execute(
        `SELECT ${INVITATION} FROM org_invitations i WHERE i.organization_id = ? AND i.pending_email = ? LIMIT 1 FOR UPDATE`,
        [organizationId, email],
      );
      return rows[0] ?? null;
    },
    async insertInvitation(tx, invitation) {
      await tx.execute(
        `INSERT INTO org_invitations (public_id, organization_id, email_normalized, roles, token_hash, invited_by_user_id, expires_at, last_sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [invitation.publicId, invitation.organizationId, invitation.email, invitation.roles, invitation.tokenHash, invitation.invitedByUserId, invitation.expiresAt, invitation.sentAt],
      );
    },
    async renewInvitation(tx, { id, tokenHash, invitedByUserId, expiresAt, sentAt }) {
      await tx.execute(
        `UPDATE org_invitations SET status = 'pending', token_hash = ?, invited_by_user_id = ?, expires_at = ?, last_sent_at = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?`,
        [tokenHash, invitedByUserId, expiresAt, sentAt, id],
      );
    },
    async decideInvitation(tx, { id, status, acceptedByUserId = null }) {
      await tx.execute(
        'UPDATE org_invitations SET status = ?, accepted_by_user_id = ?, decided_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?',
        [status, acceptedByUserId, id],
      );
    },
  });
}
