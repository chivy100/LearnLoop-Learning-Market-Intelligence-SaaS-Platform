/**
 * A skill counts as assessed while its owner has a passed attempt that a person graded. Correcting a grade can
 * therefore also take it back. A verified skill stays verified; it only remembers the assessment underneath.
 */
export async function refreshAssessedSkill(tx, { learnerUserId, skillCode }) {
  const [[skill]] = await tx.execute(
    'SELECT us.id, us.assessed_by AS assessedBy FROM user_skills us JOIN canonical_skills cs ON cs.id = us.canonical_skill_id WHERE us.owner_user_id = ? AND cs.code = ? LIMIT 1 FOR UPDATE',
    [learnerUserId, skillCode],
  );
  if (!skill) return;
  const [passed] = await tx.execute(
    `SELECT t.returned_at AS returnedAt FROM assessment_attempts t JOIN assessment_assignments aa ON aa.id = t.assignment_id JOIN assessment_versions v ON v.id = aa.assessment_version_id
      WHERE t.learner_user_id = ? AND t.status = 'returned' AND t.passed = 1 AND t.reviewer_user_id IS NOT NULL AND v.skill_code = ? ORDER BY t.returned_at DESC LIMIT 1`,
    [learnerUserId, skillCode],
  );
  if (passed.length) {
    await tx.execute("UPDATE user_skills SET verification_status = IF(verification_status = 'verified', 'verified', 'assessed'), assessed_by = 'assignment', last_assessed_at = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [passed[0].returnedAt, skill.id]);
  } else if (skill.assessedBy === 'assignment') {
    await tx.execute("UPDATE user_skills SET verification_status = IF(verification_status = 'verified', 'verified', 'self_reported'), assessed_by = NULL, last_assessed_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE id = ?", [skill.id]);
  }
}

/** The skill a pass is recorded for, and whether the learner already has it in their profile. */
export async function skillOfPass(tx, { learnerUserId, skillCode }) {
  const [[skill]] = await tx.execute(
    'SELECT cs.name, us.id IS NOT NULL AS inProfile FROM canonical_skills cs LEFT JOIN user_skills us ON us.canonical_skill_id = cs.id AND us.owner_user_id = ? WHERE cs.code = ? LIMIT 1',
    [learnerUserId, skillCode],
  );
  return skill ? { name: skill.name, inProfile: Number(skill.inProfile) === 1 } : null;
}
