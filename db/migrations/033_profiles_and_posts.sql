-- BATCH: 033_profiles_and_posts (forward-only, additive)

-- Each part of a profile is shown only when its owner says so. Pictures are files already uploaded.
ALTER TABLE learner_profiles
  ADD COLUMN interests VARCHAR(400) NULL AFTER bio,
  ADD COLUMN languages VARCHAR(160) NULL AFTER interests,
  ADD COLUMN interests_visibility ENUM('private', 'public_in_community') NOT NULL DEFAULT 'private',
  ADD COLUMN skills_visibility ENUM('private', 'public_in_community') NOT NULL DEFAULT 'private',
  ADD COLUMN activity_visibility ENUM('private', 'public_in_community') NOT NULL DEFAULT 'private',
  ADD COLUMN photo_visibility ENUM('private', 'public_in_community') NOT NULL DEFAULT 'private',
  ADD COLUMN avatar_file_id BIGINT UNSIGNED NULL,
  ADD COLUMN cover_file_id BIGINT UNSIGNED NULL,
  ADD UNIQUE KEY uq_lp_avatar_file (avatar_file_id),
  ADD UNIQUE KEY uq_lp_cover_file (cover_file_id),
  ADD CONSTRAINT fk_lp_avatar_file_id FOREIGN KEY (avatar_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT fk_lp_cover_file_id FOREIGN KEY (cover_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Pictures and documents of a post, in the order the author put them.
CREATE TABLE community_post_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  community_post_id BIGINT UNSIGNED NOT NULL,
  stored_file_id BIGINT UNSIGNED NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  alt_text VARCHAR(200) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_cpf_file (stored_file_id),
  KEY idx_cpf_post (community_post_id, position),
  CONSTRAINT fk_cpf_post_id FOREIGN KEY (community_post_id) REFERENCES community_posts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_cpf_file_id FOREIGN KEY (stored_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE community_post_tags (
  community_post_id BIGINT UNSIGNED NOT NULL,
  tag VARCHAR(30) NOT NULL,
  PRIMARY KEY (community_post_id, tag),
  KEY idx_cpt_tag (tag),
  CONSTRAINT fk_cpt_post_id FOREIGN KEY (community_post_id) REFERENCES community_posts (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE community_post_bookmarks (
  user_id BIGINT UNSIGNED NOT NULL,
  community_post_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (user_id, community_post_id),
  KEY idx_cpb_post (community_post_id),
  CONSTRAINT fk_cpb_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_cpb_post_id FOREIGN KEY (community_post_id) REFERENCES community_posts (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One unfinished post per person and group, saved while they write. tags and files are JSON text.
CREATE TABLE community_post_drafts (
  user_id BIGINT UNSIGNED NOT NULL,
  study_group_id BIGINT UNSIGNED NOT NULL,
  post_type ENUM('discussion', 'q_and_a') NOT NULL DEFAULT 'discussion',
  title VARCHAR(200) NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  tags_json VARCHAR(400) NOT NULL DEFAULT '[]',
  files_json VARCHAR(2500) NOT NULL DEFAULT '[]',
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (user_id, study_group_id),
  KEY idx_cpd_group (study_group_id),
  CONSTRAINT chk_cpd_body_len CHECK (CHAR_LENGTH(body) <= 5000),
  CONSTRAINT fk_cpd_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_cpd_group_id FOREIGN KEY (study_group_id) REFERENCES study_groups (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- A report about a person's behaviour in one group, handled by the people who run that group.
CREATE TABLE group_member_reports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  study_group_id BIGINT UNSIGNED NOT NULL,
  reporter_user_id BIGINT UNSIGNED NOT NULL,
  reported_user_id BIGINT UNSIGNED NOT NULL,
  reason_code VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reason_detail VARCHAR(500) NULL,
  status ENUM('open', 'resolved', 'dismissed') NOT NULL DEFAULT 'open',
  open_flag TINYINT GENERATED ALWAYS AS (IF(status = 'open', 1, NULL)) VIRTUAL,
  handled_by_user_id BIGINT UNSIGNED NULL,
  handled_note VARCHAR(500) NULL,
  handled_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_gmr_open (study_group_id, reporter_user_id, reported_user_id, open_flag),
  KEY idx_gmr_group_status (study_group_id, status, created_at),
  CONSTRAINT chk_gmr_self CHECK (reporter_user_id <> reported_user_id),
  CONSTRAINT fk_gmr_group_id FOREIGN KEY (study_group_id) REFERENCES study_groups (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_gmr_reporter_id FOREIGN KEY (reporter_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_gmr_reported_id FOREIGN KEY (reported_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_gmr_handler_id FOREIGN KEY (handled_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
