/**
 * Who besides the owner may open a file kept as skill evidence: someone who teaches or mentors the
 * learner in an organization the evidence is shared with right now. Checked on every download.
 */
export async function mayReviewerOpenEvidenceFile(tx, { viewerUserId, file }) {
  const [rows] = await tx.execute(
    `SELECT 1
       FROM skill_evidence se
       JOIN membership_scoped_shares share ON share.skill_evidence_id = se.id AND share.owner_user_id = se.owner_user_id AND share.share_status = 'active'
       JOIN organizations org ON org.id = share.organization_id AND org.status = 'approved'
       JOIN org_memberships owner_om ON owner_om.id = share.org_membership_id AND owner_om.status = 'active'
       JOIN org_memberships reviewer_om ON reviewer_om.organization_id = share.organization_id AND reviewer_om.user_id = ? AND reviewer_om.status = 'active'
       JOIN membership_roles mr ON mr.org_membership_id = reviewer_om.id AND mr.status = 'active' AND mr.role_code IN ('instructor', 'mentor')
       JOIN cohort_memberships cm ON cm.user_id = se.owner_user_id AND cm.org_membership_id = share.org_membership_id AND cm.status = 'active'
       JOIN cohorts c ON c.id = cm.cohort_id AND c.organization_id = share.organization_id
       JOIN instructor_assignments ia ON ia.cohort_id = c.id AND ia.organization_id = c.organization_id AND ia.user_id = reviewer_om.user_id AND ia.status = 'active'
      WHERE se.stored_file_id = ? AND se.status = 'active' AND se.redaction_state = 'active'
      LIMIT 1`,
    [viewerUserId, file.id],
  );
  return rows.length > 0;
}
