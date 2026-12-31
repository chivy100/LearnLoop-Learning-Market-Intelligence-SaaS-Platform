-- BATCH: 034_saas_foundation (forward-only, additive)
-- Invitations, organization settings, limits set by hand, and which optional notices a person turned off.

CREATE TABLE org_invitations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NOT NULL,
  email_normalized VARCHAR(254) NOT NULL,
  roles VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  -- Only the hash of the one-time code is kept.
  token_hash BINARY(32) NOT NULL,
  status ENUM('pending', 'accepted', 'declined', 'revoked', 'expired') NOT NULL DEFAULT 'pending',
  invited_by_user_id BIGINT UNSIGNED NOT NULL,
  accepted_by_user_id BIGINT UNSIGNED NULL,
  expires_at DATETIME(3) NOT NULL,
  last_sent_at DATETIME(3) NOT NULL,
  decided_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  -- One waiting invitation for one address in one organization.
  pending_email VARCHAR(254) GENERATED ALWAYS AS (IF(status = 'pending', email_normalized, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_oi_public_id (public_id),
  UNIQUE KEY uq_oi_token_hash (token_hash),
  UNIQUE KEY uq_oi_pending (organization_id, pending_email),
  KEY idx_oi_org_recent (organization_id, id),
  CONSTRAINT fk_oi_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_oi_invited_by FOREIGN KEY (invited_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_oi_accepted_by FOREIGN KEY (accepted_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE organizations
  ADD COLUMN contact_email VARCHAR(254) NULL AFTER description,
  ADD COLUMN website_url VARCHAR(500) NULL AFTER contact_email,
  ADD COLUMN logo_file_id BIGINT UNSIGNED NULL AFTER website_url,
  ADD CONSTRAINT fk_orgs_logo_file FOREIGN KEY (logo_file_id) REFERENCES stored_files (id) ON DELETE SET NULL ON UPDATE RESTRICT;

-- No row, or NULL in a column, means no limit.
CREATE TABLE organization_limits (
  organization_id BIGINT UNSIGNED NOT NULL,
  seat_limit INT UNSIGNED NULL,
  storage_limit_bytes BIGINT UNSIGNED NULL,
  updated_by_user_id BIGINT UNSIGNED NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (organization_id),
  CONSTRAINT fk_ol_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_ol_updated_by FOREIGN KEY (updated_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE notification_mutes (
  user_id BIGINT UNSIGNED NOT NULL,
  category_code VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (user_id, category_code),
  CONSTRAINT fk_nm_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
