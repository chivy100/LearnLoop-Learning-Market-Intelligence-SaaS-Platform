import { redactAttempts } from '../assessment/attempt-redaction.js';

/** Provisional periods (decision Q11). Nothing here runs unless an operator starts it. */
export const RETENTION = Object.freeze({ closedOrganizationDays: 90, attemptMonths: 24 });
const BATCH = 500;
const GONE = '[Deleted]';

const OLD_ATTEMPTS = `FROM assessment_attempts t JOIN assessment_assignments a ON a.id = t.assignment_id LEFT JOIN cohorts c ON c.id = a.cohort_id
  WHERE t.redacted_at IS NULL AND t.status <> 'in_progress' AND GREATEST(COALESCE(t.returned_at, t.submitted_at, t.started_at), COALESCE(c.end_date, t.started_at)) < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ${RETENTION.attemptMonths} MONTH)`;
const CLOSED = `status = 'closed' AND erased_at IS NULL AND closed_at < DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ${RETENTION.closedOrganizationDays} DAY)`;

/** What would go. Changes nothing. */
export async function planRetention(tx) {
  const [organizations] = await tx.execute(`SELECT id, public_id AS publicId, name, closed_at AS closedAt FROM organizations WHERE ${CLOSED} ORDER BY id`);
  const [[old]] = await tx.execute(`SELECT COUNT(*) AS total ${OLD_ATTEMPTS}`);
  return { organizations, attempts: Number(old.total) };
}

/** Removes the words, files and personal links a closed organization still holds. Its name and record of decisions stay. */
export async function eraseOrganization(tx, organizationId) {
  const [found] = await tx.execute(`SELECT id FROM organizations WHERE id = ? AND ${CLOSED} FOR UPDATE`, [organizationId]);
  if (!found[0]) return false;
  const [attempts] = await tx.execute('SELECT t.id FROM assessment_attempts t JOIN assessment_assignments a ON a.id = t.assignment_id WHERE a.organization_id = ? AND t.redacted_at IS NULL', [organizationId]);
  for (let at = 0; at < attempts.length; at += BATCH) await redactAttempts(tx, attempts.slice(at, at + BATCH).map((row) => row.id));
  const run = (sql) => tx.execute(sql, [organizationId]);
  await run(`UPDATE stored_files f JOIN community_post_files pf ON pf.stored_file_id = f.id JOIN community_posts p ON p.id = pf.community_post_id JOIN study_groups g ON g.id = p.study_group_id
    SET f.deleted_at = UTC_TIMESTAMP(3), f.attached_at = NULL, f.updated_at = UTC_TIMESTAMP(3) WHERE g.organization_id = ? AND f.deleted_at IS NULL`);
  await run('UPDATE stored_files SET deleted_at = UTC_TIMESTAMP(3), attached_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE organization_id = ? AND deleted_at IS NULL');
  await run(`UPDATE post_comments c JOIN community_posts p ON p.id = c.community_post_id JOIN study_groups g ON g.id = p.study_group_id SET c.body = '${GONE}', c.updated_at = UTC_TIMESTAMP(3) WHERE g.organization_id = ?`);
  await run(`UPDATE community_posts p JOIN study_groups g ON g.id = p.study_group_id SET p.title = '${GONE}', p.body = '${GONE}', p.updated_at = UTC_TIMESTAMP(3) WHERE g.organization_id = ?`);
  await run('UPDATE learning_pulses SET notes = NULL, progress_note = NULL, difficult_topic = NULL, needs_help = NULL WHERE organization_id = ?');
  await run(`UPDATE feedback_submissions SET topic = '${GONE}', body = '${GONE}' WHERE organization_id = ?`);
  await run('DELETE lp FROM learning_progress lp JOIN learning_modules m ON m.id = lp.module_id WHERE m.organization_id = ?');
  await run(`UPDATE learning_modules SET title = '${GONE}', summary_text = NULL, items = JSON_ARRAY(), status = 'archived', revision = revision + 1, updated_at = UTC_TIMESTAMP(3) WHERE organization_id = ?`);
  await run("UPDATE org_invitations SET status = IF(status = 'pending', 'revoked', status), email_normalized = CONCAT('closed-', public_id), updated_at = UTC_TIMESTAMP(3) WHERE organization_id = ?");
  await run(`UPDATE org_memberships SET status = 'revoked', revoked_at = UTC_TIMESTAMP(3), revoke_reason = 'organization_closed', permission_version = permission_version + 1, updated_at = UTC_TIMESTAMP(3) WHERE organization_id = ? AND status = 'active'`);
  await run('UPDATE organizations SET description = NULL, contact_email = NULL, website_url = NULL, logo_file_id = NULL, erased_at = UTC_TIMESTAMP(3), updated_at = UTC_TIMESTAMP(3) WHERE id = ?');
  return true;
}

/** Carries the plan out, each organization and each batch in its own transaction, so a stop loses nothing. */
export async function applyRetention({ dbGateway, auditWriter, operatorRef }) {
  const record = (tx, targetType, targetRef, metadata) => auditWriter.record({ tx, actorUserId: null, actionCode: 'CLI_RETENTION_APPLIED', targetType, targetRef, outcome: 'success', reasonText: operatorRef.slice(0, 200), metadata });
  const plan = await dbGateway.withConnection(planRetention);
  let organizations = 0;
  for (const organization of plan.organizations) {
    organizations += await dbGateway.withTransaction(async (tx) => {
      if (!await eraseOrganization(tx, organization.id)) return 0;
      await record(tx, 'organization', organization.publicId, {});
      return 1;
    });
  }
  let attempts = 0;
  for (;;) {
    const done = await dbGateway.withTransaction(async (tx) => {
      const [rows] = await tx.execute(`SELECT t.id ${OLD_ATTEMPTS} ORDER BY t.id LIMIT ${BATCH} FOR UPDATE OF t`);
      if (rows.length === 0) return 0;
      await redactAttempts(tx, rows.map((row) => row.id));
      await record(tx, 'assessment_attempts', 'retention', { count: rows.length });
      return rows.length;
    });
    attempts += done;
    if (done < BATCH) return { organizations, attempts };
  }
}
