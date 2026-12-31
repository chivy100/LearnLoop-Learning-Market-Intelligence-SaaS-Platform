-- BATCH: 036_member_directory (forward-only, additive)

-- Nobody is listed until they say so. Being listed is what makes following possible.
ALTER TABLE learner_profiles
  ADD COLUMN directory_visibility ENUM('private', 'public_in_community') NOT NULL DEFAULT 'private';

CREATE TABLE member_follows (
  follower_user_id BIGINT UNSIGNED NOT NULL,
  followed_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (follower_user_id, followed_user_id),
  KEY idx_mf_followed (followed_user_id, created_at),
  CONSTRAINT fk_mf_follower_id FOREIGN KEY (follower_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_mf_followed_id FOREIGN KEY (followed_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
