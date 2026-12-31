-- BATCH: 031_files_and_mfa (forward-only, additive)

-- One row per uploaded file. The bytes live in the storage adapter under storage_key, never under the
-- name the person gave the file. attached_at stays empty until something uses the file.
CREATE TABLE stored_files (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  owner_user_id BIGINT UNSIGNED NOT NULL,
  organization_id BIGINT UNSIGNED NULL,
  purpose VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  storage_key VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  original_name VARCHAR(160) NOT NULL,
  media_type VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  sha256 BINARY(32) NOT NULL,
  width SMALLINT UNSIGNED NULL,
  height SMALLINT UNSIGNED NULL,
  scan_status ENUM('not_scanned', 'clean', 'infected') NOT NULL DEFAULT 'not_scanned',
  attached_at DATETIME(3) NULL,
  released_at DATETIME(3) NULL,
  deleted_at DATETIME(3) NULL,
  purged_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sf_public_id (public_id),
  UNIQUE KEY uq_sf_storage_key (storage_key),
  KEY idx_sf_owner (owner_user_id, deleted_at),
  KEY idx_sf_org (organization_id, deleted_at),
  KEY idx_sf_purge (purged_at, attached_at, created_at),
  CONSTRAINT chk_sf_purged CHECK (purged_at IS NULL OR deleted_at IS NOT NULL),
  CONSTRAINT fk_sf_owner_id FOREIGN KEY (owner_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_sf_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Evidence is either a link or a file kept in LearnLoop.
ALTER TABLE skill_evidence
  DROP CHECK chk_se_url_redaction,
  MODIFY COLUMN evidence_type ENUM('github', 'portfolio', 'public_demo', 'external_document', 'uploaded_file') NOT NULL DEFAULT 'github',
  ADD COLUMN stored_file_id BIGINT UNSIGNED NULL AFTER evidence_url,
  ADD UNIQUE KEY uq_se_stored_file (stored_file_id),
  ADD CONSTRAINT chk_se_source_redaction CHECK (
    (redaction_state = 'active' AND redacted_at IS NULL
      AND ((evidence_url IS NOT NULL AND stored_file_id IS NULL AND evidence_type <> 'uploaded_file' AND (evidence_url LIKE 'https://%' OR evidence_url LIKE 'http://%'))
        OR (evidence_url IS NULL AND stored_file_id IS NOT NULL AND evidence_type = 'uploaded_file')))
    OR (redaction_state = 'redacted' AND redacted_at IS NOT NULL AND evidence_url IS NULL AND stored_file_id IS NULL AND status = 'withdrawn')
  ),
  ADD CONSTRAINT fk_se_stored_file_id FOREIGN KEY (stored_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Two-step sign-in with an authenticator app. The secret is encrypted by the application.
CREATE TABLE user_mfa_factors (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  secret_encrypted VARBINARY(128) NOT NULL,
  status ENUM('pending', 'active') NOT NULL DEFAULT 'pending',
  last_used_step BIGINT UNSIGNED NULL,
  confirmed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_umf_user (user_id),
  CONSTRAINT chk_umf_confirmed CHECK ((status = 'active') = (confirmed_at IS NOT NULL)),
  CONSTRAINT fk_umf_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE user_mfa_recovery_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  code_hash BINARY(32) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_umrc_user_code (user_id, code_hash),
  CONSTRAINT fk_umrc_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The password was right; the code is still missing. Only the hash of the challenge is kept.
CREATE TABLE user_mfa_challenges (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash BINARY(32) NOT NULL,
  token_version_snapshot BIGINT UNSIGNED NOT NULL,
  failed_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_umc_token (token_hash),
  KEY idx_umc_user (user_id, created_at),
  KEY idx_umc_expires (expires_at),
  CONSTRAINT fk_umc_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
