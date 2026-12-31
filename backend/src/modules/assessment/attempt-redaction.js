/** Scores stay so that finished class results keep adding up; what the person wrote, handed in and was told goes. */
export async function redactAttempts(tx, attemptIds) {
  if (attemptIds.length === 0) return;
  const marks = attemptIds.map(() => '?').join(', ');
  // The bytes are removed by the next clean-up run; from now on nobody can open them.
  await tx.execute(
    `UPDATE stored_files f JOIN assessment_answers s ON s.stored_file_id = f.id
        SET f.deleted_at = UTC_TIMESTAMP(3), f.attached_at = NULL, f.updated_at = UTC_TIMESTAMP(3) WHERE s.attempt_id IN (${marks}) AND f.deleted_at IS NULL`,
    attemptIds,
  );
  await tx.execute(`UPDATE assessment_answers SET answer = NULL, stored_file_id = NULL, comment_text = NULL, updated_at = UTC_TIMESTAMP(3) WHERE attempt_id IN (${marks})`, attemptIds);
  await tx.execute(
    `UPDATE assessment_attempts SET feedback_text = NULL, redacted_at = UTC_TIMESTAMP(3), revision = revision + 1, updated_at = UTC_TIMESTAMP(3),
        submitted_at = IF(status = 'in_progress', UTC_TIMESTAMP(3), submitted_at),
        returned_at = COALESCE(returned_at, UTC_TIMESTAMP(3)), status = IF(status = 'redo_requested', status, 'returned') WHERE id IN (${marks})`,
    attemptIds,
  );
}
