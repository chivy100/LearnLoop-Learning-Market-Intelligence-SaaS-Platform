-- BATCH: 037_moderation_appeals (forward-only, additive)

-- An author asks once for a hide or remove decision to be looked at again. The words go when the account closes.
CREATE TABLE content_appeals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  moderation_action_id BIGINT UNSIGNED NOT NULL,
  study_group_id BIGINT UNSIGNED NOT NULL,
  appellant_user_id BIGINT UNSIGNED NOT NULL,
  reason_text VARCHAR(500) NULL,
  status ENUM('pending', 'upheld', 'overturned', 'withdrawn') NOT NULL DEFAULT 'pending',
  decided_by_user_id BIGINT UNSIGNED NULL,
  decision_note VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  decided_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ca_action (moderation_action_id),
  KEY idx_ca_group_status (study_group_id, status, created_at),
  KEY idx_ca_appellant (appellant_user_id),
  CONSTRAINT fk_ca_action_id FOREIGN KEY (moderation_action_id) REFERENCES moderation_actions (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_ca_group_id FOREIGN KEY (study_group_id) REFERENCES study_groups (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_ca_appellant_id FOREIGN KEY (appellant_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_ca_decided_by FOREIGN KEY (decided_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
