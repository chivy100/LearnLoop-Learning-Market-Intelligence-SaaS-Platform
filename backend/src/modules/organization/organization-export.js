const NAME = "IF(u.status = 'disabled_pseudonymized', NULL, u.display_name)";
const iso = (value) => (value instanceof Date ? value.toISOString() : value);
const plain = (rows) => rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, iso(value)])));

/**
 * What the organization itself owns. Work, journals, check-ins and feedback belong to the people who
 * wrote them, so the file only says that they are left out.
 */
const PARTS = Object.freeze({
  members: `SELECT ${NAME} AS name, IF(u.status = 'disabled_pseudonymized', NULL, u.email_normalized) AS email, om.status, om.created_at AS joinedAt,
      (SELECT GROUP_CONCAT(mr.role_code ORDER BY mr.role_code) FROM membership_roles mr WHERE mr.org_membership_id = om.id AND mr.status = 'active') AS roles
    FROM org_memberships om JOIN users u ON u.id = om.user_id WHERE om.organization_id = ? AND om.status = 'active' ORDER BY om.id`,
  units: 'SELECT code, name, status FROM education_units WHERE organization_id = ? ORDER BY id',
  programs: 'SELECT p.code, p.name, p.status, e.code AS unitCode FROM programs p LEFT JOIN education_units e ON e.id = p.education_unit_id WHERE p.organization_id = ? ORDER BY p.id',
  classes: "SELECT c.code, c.name, c.term_label AS term, DATE_FORMAT(c.start_date, '%Y-%m-%d') AS startDate, DATE_FORMAT(c.end_date, '%Y-%m-%d') AS endDate, c.status, p.code AS programCode FROM cohorts c LEFT JOIN programs p ON p.id = c.program_id WHERE c.organization_id = ? ORDER BY c.id",
  classLearners: `SELECT c.code AS classCode, ${NAME} AS name, cm.status, cm.enrolled_at AS enrolledAt FROM cohort_memberships cm JOIN cohorts c ON c.id = cm.cohort_id JOIN users u ON u.id = cm.user_id WHERE c.organization_id = ? ORDER BY cm.id`,
  classStaff: `SELECT c.code AS classCode, ${NAME} AS name, ia.role_scope AS role, ia.status FROM instructor_assignments ia JOIN cohorts c ON c.id = ia.cohort_id JOIN users u ON u.id = ia.user_id WHERE ia.organization_id = ? ORDER BY ia.id`,
  questions: 'SELECT question_type AS type, prompt_text AS prompt, skill_code AS skill, content, status FROM assessment_questions WHERE organization_id = ? ORDER BY id',
  rubrics: 'SELECT title, content, status FROM assessment_rubrics WHERE organization_id = ? ORDER BY id',
  assessments: 'SELECT title, skill_code AS skill, is_practice AS practice, status, draft_content AS content FROM assessments WHERE organization_id = ? ORDER BY id',
  assignments: 'SELECT v.title, a.target_type AS target, c.code AS classCode, a.opens_at AS opensAt, a.due_at AS dueAt, a.max_attempts AS maxAttempts, a.status FROM assessment_assignments a JOIN assessment_versions v ON v.id = a.assessment_version_id LEFT JOIN cohorts c ON c.id = a.cohort_id WHERE a.organization_id = ? ORDER BY a.id',
  learningMaterials: 'SELECT title, summary_text AS summary, skill_code AS skill, items, status FROM learning_modules WHERE organization_id = ? ORDER BY id',
  improvementProposals: 'SELECT title, problem_summary AS problem, evidence_summary AS evidence, status, decision_reason AS decisionReason, implementation_note AS implementation, outcome_summary AS outcome, created_at AS createdAt FROM improvement_proposals WHERE organization_id = ? ORDER BY id',
  youSaidWeDid: 'SELECT summary_headline AS headline, status, action_or_reason AS answer, published_at AS publishedAt FROM you_said_we_did_items WHERE organization_id = ? ORDER BY id',
  files: 'SELECT purpose, original_name AS name, media_type AS type, byte_size AS bytes FROM stored_files WHERE organization_id = ? AND deleted_at IS NULL AND attached_at IS NOT NULL ORDER BY id',
});
/** Files people handed in for their own work are theirs too. */
export const ORGANIZATION_FILE_PURPOSES = Object.freeze(['org_logo', 'learning_file']);

export async function readOrganizationExport(tx, organizationId) {
  const data = {};
  for (const [name, sql] of Object.entries(PARTS)) {
    const [rows] = await tx.execute(sql, [organizationId]);
    data[name] = plain(rows);
  }
  data.files = data.files.filter((file) => ORGANIZATION_FILE_PURPOSES.includes(file.purpose));
  return { ...data, notIncluded: ['learner_work', 'journals_and_checkins', 'feedback', 'community_posts', 'file_contents'] };
}
