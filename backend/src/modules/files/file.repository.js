const COLUMNS = `id, public_id AS publicId, owner_user_id AS ownerUserId, organization_id AS organizationId, purpose, storage_key AS storageKey,
  original_name AS originalName, media_type AS mediaType, byte_size AS byteSize, width, height, scan_status AS scanStatus,
  attached_at AS attachedAt, deleted_at AS deletedAt, created_at AS createdAt`;

export function createFileRepository() {
  return Object.freeze({
    async insert(tx, file) {
      const [result] = await tx.execute(
        `INSERT INTO stored_files (public_id, owner_user_id, organization_id, purpose, storage_key, original_name, media_type, byte_size, sha256, width, height, scan_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [file.publicId, file.ownerUserId, file.organizationId ?? null, file.purpose, file.storageKey, file.originalName, file.mediaType, file.byteSize, file.sha256, file.width, file.height, file.scanStatus],
      );
      return result.insertId;
    },
    async lockUploader(tx, userId) {
      const [rows] = await tx.execute('SELECT id, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE', [userId]);
      return rows[0] ?? null;
    },
    async usedBytes(tx, ownerUserId) {
      const [rows] = await tx.execute('SELECT COALESCE(SUM(byte_size), 0) AS total FROM stored_files WHERE owner_user_id = ? AND deleted_at IS NULL', [ownerUserId]);
      return Number(rows[0].total);
    },
    async find(tx, publicId, { lock = false } = {}) {
      const [rows] = await tx.execute(`SELECT ${COLUMNS} FROM stored_files WHERE public_id = ? AND deleted_at IS NULL LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [publicId]);
      return rows[0] ?? null;
    },
    async markAttached(tx, id) {
      await tx.execute('UPDATE stored_files SET attached_at = UTC_TIMESTAMP(3), released_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [id]);
    },
    async markReleased(tx, id) {
      await tx.execute('UPDATE stored_files SET attached_at = NULL, released_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND deleted_at IS NULL', [id]);
    },
    async markDeleted(tx, id) {
      await tx.execute('UPDATE stored_files SET deleted_at = UTC_TIMESTAMP(3), attached_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE id = ? AND deleted_at IS NULL', [id]);
    },
    async expireUnused(tx, before) {
      const [result] = await tx.execute(
        'UPDATE stored_files SET deleted_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE deleted_at IS NULL AND attached_at IS NULL AND COALESCE(released_at, created_at) < ?',
        [before],
      );
      return result.affectedRows;
    },
    async listToPurge(tx, limit) {
      const [rows] = await tx.execute('SELECT id, storage_key AS storageKey FROM stored_files WHERE deleted_at IS NOT NULL AND purged_at IS NULL ORDER BY id LIMIT ?', [String(limit)]);
      return rows;
    },
    // The row stays, because history may point at it; the name a person gave the file does not.
    async markPurged(tx, id) {
      await tx.execute("UPDATE stored_files SET purged_at = UTC_TIMESTAMP(3), original_name = '[deleted]', updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
    },
  });
}
