export function createMfaRepository() {
  return Object.freeze({
    async lockUser(tx, userId) {
      const [rows] = await tx.execute('SELECT id, public_id AS publicId, email_display AS email, status, CAST(token_version AS CHAR) AS tokenVersion FROM users WHERE id = ? LIMIT 1 FOR UPDATE', [userId]);
      return rows[0] ?? null;
    },
    async findFactor(tx, userId, { lock = false } = {}) {
      const [rows] = await tx.execute(
        `SELECT id, status, secret_encrypted AS sealed, last_used_step AS lastUsedStep, confirmed_at AS confirmedAt FROM user_mfa_factors WHERE user_id = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
        [userId],
      );
      return rows[0] ?? null;
    },
    async savePending(tx, userId, sealed) {
      await tx.execute("DELETE FROM user_mfa_factors WHERE user_id = ? AND status = 'pending'", [userId]);
      await tx.execute('INSERT INTO user_mfa_factors (user_id, secret_encrypted) VALUES (?, ?)', [userId, sealed]);
    },
    async activate(tx, id, step) {
      await tx.execute("UPDATE user_mfa_factors SET status = 'active', confirmed_at = UTC_TIMESTAMP(3), last_used_step = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [step, id]);
    },
    async markStepUsed(tx, id, step) {
      await tx.execute('UPDATE user_mfa_factors SET last_used_step = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [step, id]);
    },
    /** After a right code the count starts again. */
    async clearFailures(tx, userId) {
      await tx.execute('UPDATE user_mfa_challenges SET failed_attempts = 0, updated_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND failed_attempts > 0', [userId]);
    },
    async replaceRecoveryCodes(tx, userId, hashes) {
      await tx.execute('DELETE FROM user_mfa_recovery_codes WHERE user_id = ?', [userId]);
      for (const hash of hashes) await tx.execute('INSERT INTO user_mfa_recovery_codes (user_id, code_hash) VALUES (?, ?)', [userId, hash]);
    },
    async useRecoveryCode(tx, userId, hash) {
      const [result] = await tx.execute('UPDATE user_mfa_recovery_codes SET used_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE user_id = ? AND code_hash = ? AND used_at IS NULL', [userId, hash]);
      return result.affectedRows === 1;
    },
    async countRecoveryCodes(tx, userId) {
      const [rows] = await tx.execute('SELECT COUNT(*) AS total FROM user_mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL', [userId]);
      return Number(rows[0].total);
    },
    async insertChallenge(tx, { userId, tokenHash, tokenVersion, expiresAt }) {
      // Rows of the last hour stay: they count the wrong codes.
      await tx.execute('DELETE FROM user_mfa_challenges WHERE user_id = ? AND created_at < UTC_TIMESTAMP(3) - INTERVAL 1 HOUR', [userId]);
      await tx.execute('INSERT INTO user_mfa_challenges (user_id, token_hash, token_version_snapshot, expires_at) VALUES (?, ?, ?, ?)', [userId, tokenHash, tokenVersion, expiresAt]);
    },
    async recentFailures(tx, userId) {
      const [rows] = await tx.execute('SELECT COALESCE(SUM(failed_attempts), 0) AS total FROM user_mfa_challenges WHERE user_id = ? AND created_at >= UTC_TIMESTAMP(3) - INTERVAL 1 HOUR', [userId]);
      return Number(rows[0].total);
    },
    async findChallenge(tx, tokenHash, { lock = false } = {}) {
      const [rows] = await tx.execute(
        `SELECT id, user_id AS userId, CAST(token_version_snapshot AS CHAR) AS tokenVersion, failed_attempts AS failedAttempts,
                (consumed_at IS NULL AND expires_at > UTC_TIMESTAMP(3)) AS usable
         FROM user_mfa_challenges WHERE token_hash = ? LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
        [tokenHash],
      );
      return rows[0] ?? null;
    },
    async countFailure(tx, id) {
      await tx.execute('UPDATE user_mfa_challenges SET failed_attempts = failed_attempts + 1, updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [id]);
    },
    async consumeChallenge(tx, id) {
      await tx.execute('UPDATE user_mfa_challenges SET consumed_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?', [id]);
    },
    async removeAll(tx, userId) {
      await tx.execute('DELETE FROM user_mfa_challenges WHERE user_id = ?', [userId]);
      await tx.execute('DELETE FROM user_mfa_recovery_codes WHERE user_id = ?', [userId]);
      const [result] = await tx.execute('DELETE FROM user_mfa_factors WHERE user_id = ?', [userId]);
      return result.affectedRows > 0;
    },
    async holdsPlatformRole(tx, userId) {
      const [rows] = await tx.execute("SELECT 1 FROM platform_role_grants WHERE user_id = ? AND status = 'active' AND role_code IN ('platform_admin', 'platform_moderator') LIMIT 1", [userId]);
      return rows.length > 0;
    },
  });
}
