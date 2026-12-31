-- BATCH: 035_learning_materials (forward-only, additive)

-- Reading, links and files an organization prepares for its learners. items holds the parts in order;
-- revision rises on every change so that two people editing the same row cannot overwrite each other.
CREATE TABLE learning_modules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  summary_text VARCHAR(1000) NULL,
  skill_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  items JSON NOT NULL,
  status ENUM('draft', 'published', 'archived') NOT NULL DEFAULT 'draft',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lm_public_id (public_id),
  KEY idx_lm_org_status (organization_id, status, updated_at),
  CONSTRAINT fk_lm_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_lm_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Who may read a module: one class, or every learner of the organization when cohort_id is NULL.
CREATE TABLE learning_module_audiences (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  module_id BIGINT UNSIGNED NOT NULL,
  cohort_id BIGINT UNSIGNED NULL,
  audience_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(cohort_id, 0)) STORED,
  shared_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lma_module_audience (module_id, audience_key),
  KEY idx_lma_cohort (cohort_id),
  CONSTRAINT fk_lma_module_id FOREIGN KEY (module_id) REFERENCES learning_modules (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_lma_cohort_id FOREIGN KEY (cohort_id) REFERENCES cohorts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_lma_shared_by FOREIGN KEY (shared_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE learning_module_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  module_id BIGINT UNSIGNED NOT NULL,
  stored_file_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lmf_stored_file (stored_file_id),
  KEY idx_lmf_module (module_id),
  CONSTRAINT fk_lmf_module_id FOREIGN KEY (module_id) REFERENCES learning_modules (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_lmf_stored_file_id FOREIGN KEY (stored_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- item_ref names a part of the module. Marks of parts that were removed later are simply not counted.
CREATE TABLE learning_progress (
  module_id BIGINT UNSIGNED NOT NULL,
  learner_user_id BIGINT UNSIGNED NOT NULL,
  item_ref VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  done_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (module_id, learner_user_id, item_ref),
  KEY idx_lp_learner (learner_user_id),
  CONSTRAINT fk_lprog_module_id FOREIGN KEY (module_id) REFERENCES learning_modules (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_lprog_learner_id FOREIGN KEY (learner_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
