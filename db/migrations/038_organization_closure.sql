-- BATCH: 038_organization_closure (forward-only, additive)

-- A closed organization keeps its data so that it can be reopened. erased_at says the data is gone and it cannot.
ALTER TABLE organizations
  MODIFY COLUMN status ENUM('draft', 'approved', 'suspended', 'closed') NOT NULL DEFAULT 'draft',
  ADD COLUMN closed_at DATETIME(3) NULL AFTER suspend_reason,
  ADD COLUMN closed_by_user_id BIGINT UNSIGNED NULL AFTER closed_at,
  ADD COLUMN close_reason VARCHAR(500) NULL AFTER closed_by_user_id,
  ADD COLUMN erased_at DATETIME(3) NULL AFTER close_reason,
  ADD CONSTRAINT fk_orgs_closed_by FOREIGN KEY (closed_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT;
