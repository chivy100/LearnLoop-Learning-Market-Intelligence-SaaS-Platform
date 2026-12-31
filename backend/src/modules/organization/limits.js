import { AppError } from '../../shared/errors/app-error.js';

/**
 * Stops a new seat being taken when the organization's limit is used up. The limit row is locked first,
 * so two people joining at once cannot both take the last seat. No row, or no number, means no limit.
 */
export async function assertSeatFree(tx, organizationId, { countInvitations = false } = {}) {
  const [limits] = await tx.execute('SELECT seat_limit AS seatLimit FROM organization_limits WHERE organization_id = ? LIMIT 1 FOR UPDATE', [organizationId]);
  const seatLimit = limits?.[0]?.seatLimit;
  if (seatLimit === null || seatLimit === undefined) return;
  const [members] = await tx.execute("SELECT id FROM org_memberships WHERE organization_id = ? AND status = 'active' FOR SHARE", [organizationId]);
  let used = members.length;
  if (countInvitations) {
    const [waiting] = await tx.execute(
      "SELECT id FROM org_invitations WHERE organization_id = ? AND status = 'pending' AND expires_at > UTC_TIMESTAMP(3) FOR SHARE",
      [organizationId],
    );
    used += waiting.length;
  }
  if (used >= Number(seatLimit)) {
    throw new AppError({ statusCode: 409, code: 'SEAT_LIMIT_REACHED', message: 'The organization has used all of its seats' });
  }
}

/** Refuses a file for an organization that would pass its storage limit. */
export async function assertStorageFree(tx, organizationId, byteSize) {
  const [limits] = await tx.execute('SELECT storage_limit_bytes AS storageLimit FROM organization_limits WHERE organization_id = ? LIMIT 1 FOR UPDATE', [organizationId]);
  const storageLimit = limits?.[0]?.storageLimit;
  if (storageLimit === null || storageLimit === undefined) return;
  const [rows] = await tx.execute('SELECT byte_size AS byteSize FROM stored_files WHERE organization_id = ? AND deleted_at IS NULL FOR SHARE', [organizationId]);
  const used = rows.reduce((total, row) => total + Number(row.byteSize), 0);
  if (used + byteSize > Number(storageLimit)) {
    throw new AppError({ statusCode: 409, code: 'ORG_STORAGE_LIMIT_REACHED', message: 'The organization storage is full', details: [{ field: 'file', issue: 'ORG_STORAGE_LIMIT_REACHED', message: 'The organization storage is full' }] });
  }
}
