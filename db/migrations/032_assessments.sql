-- BATCH: 032_assessments (forward-only, additive)

-- What an organization writes for itself (organization_id set) or LearnLoop offers to everyone (NULL).
-- content holds the prompt, options, answers and explanation; revision rises on every change so that two
-- people editing the same row cannot overwrite each other.
CREATE TABLE assessment_questions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NULL,
  question_type ENUM('single', 'multiple', 'short_answer', 'essay', 'file') NOT NULL,
  prompt_text VARCHAR(2000) NOT NULL,
  skill_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  content JSON NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_aq_public_id (public_id),
  KEY idx_aq_org_status (organization_id, status, updated_at),
  CONSTRAINT fk_aq_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aq_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE assessment_rubrics (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NULL,
  title VARCHAR(160) NOT NULL,
  content JSON NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_ar_public_id (public_id),
  KEY idx_ar_org_status (organization_id, status, updated_at),
  CONSTRAINT fk_ar_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_ar_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- draft_content is what the editor works on. Learners only ever see a published version.
CREATE TABLE assessments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NULL,
  title VARCHAR(160) NOT NULL,
  skill_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  is_practice TINYINT(1) NOT NULL DEFAULT 0,
  status ENUM('draft', 'published', 'retired') NOT NULL DEFAULT 'draft',
  draft_content JSON NOT NULL,
  draft_changed TINYINT(1) NOT NULL DEFAULT 1,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_asm_public_id (public_id),
  KEY idx_asm_org_status (organization_id, status, updated_at),
  CONSTRAINT fk_asm_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_asm_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- A published version is a full copy and never changes: the application may insert and read, nothing else.
CREATE TABLE assessment_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  version_no INT UNSIGNED NOT NULL,
  title VARCHAR(160) NOT NULL,
  skill_code VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  content JSON NOT NULL,
  total_points DECIMAL(7,2) NOT NULL,
  needs_reviewer TINYINT(1) NOT NULL,
  published_by_user_id BIGINT UNSIGNED NULL,
  published_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_av_assessment_no (assessment_id, version_no),
  CONSTRAINT chk_av_points CHECK (total_points > 0),
  CONSTRAINT fk_av_assessment_id FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_av_published_by FOREIGN KEY (published_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cohort_id is the class the work belongs to; its instructors grade it. A named reviewer may grade as well.
CREATE TABLE assessment_assignments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  organization_id BIGINT UNSIGNED NOT NULL,
  assessment_version_id BIGINT UNSIGNED NOT NULL,
  target_type ENUM('cohort', 'individual', 'organization') NOT NULL,
  cohort_id BIGINT UNSIGNED NULL,
  reviewer_user_id BIGINT UNSIGNED NULL,
  opens_at DATETIME(3) NOT NULL,
  due_at DATETIME(3) NULL,
  allow_late TINYINT(1) NOT NULL DEFAULT 0,
  max_attempts TINYINT UNSIGNED NOT NULL DEFAULT 1,
  note_text VARCHAR(1000) NULL,
  status ENUM('open', 'closed') NOT NULL DEFAULT 'open',
  closed_at DATETIME(3) NULL,
  reminded_at DATETIME(3) NULL,
  created_by_user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_aa_public_id (public_id),
  KEY idx_aa_org_status (organization_id, status, created_at),
  KEY idx_aa_cohort (cohort_id, status),
  KEY idx_aa_reviewer (reviewer_user_id, status),
  KEY idx_aa_due (status, due_at),
  CONSTRAINT chk_aa_dates CHECK (due_at IS NULL OR due_at > opens_at),
  CONSTRAINT chk_aa_attempts CHECK (max_attempts BETWEEN 1 AND 10),
  CONSTRAINT chk_aa_target CHECK (target_type <> 'cohort' OR cohort_id IS NOT NULL),
  CONSTRAINT chk_aa_closed CHECK ((status = 'closed') = (closed_at IS NOT NULL)),
  CONSTRAINT fk_aa_org_id FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aa_version_id FOREIGN KEY (assessment_version_id) REFERENCES assessment_versions (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aa_cohort_id FOREIGN KEY (cohort_id) REFERENCES cohorts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aa_reviewer_id FOREIGN KEY (reviewer_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aa_created_by FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE assessment_assignment_people (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assignment_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_aap_assignment_user (assignment_id, user_id),
  KEY idx_aap_user (user_id),
  CONSTRAINT fk_aap_assignment_id FOREIGN KEY (assignment_id) REFERENCES assessment_assignments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aap_user_id FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One attempt of one learner. Only one attempt per learner can be open at a time.
CREATE TABLE assessment_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  public_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  assignment_id BIGINT UNSIGNED NOT NULL,
  learner_user_id BIGINT UNSIGNED NOT NULL,
  attempt_no TINYINT UNSIGNED NOT NULL,
  status ENUM('in_progress', 'submitted', 'returned', 'redo_requested') NOT NULL DEFAULT 'in_progress',
  open_marker TINYINT UNSIGNED GENERATED ALWAYS AS (IF(status = 'in_progress', 1, NULL)) STORED,
  started_at DATETIME(3) NOT NULL,
  deadline_at DATETIME(3) NULL,
  submitted_at DATETIME(3) NULL,
  is_late TINYINT(1) NOT NULL DEFAULT 0,
  points DECIMAL(7,2) NULL,
  score_pct DECIMAL(5,2) NULL,
  passed TINYINT(1) NULL,
  feedback_text VARCHAR(4000) NULL,
  reviewer_user_id BIGINT UNSIGNED NULL,
  returned_at DATETIME(3) NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  redacted_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_aat_public_id (public_id),
  UNIQUE KEY uq_aat_number (assignment_id, learner_user_id, attempt_no),
  UNIQUE KEY uq_aat_one_open (assignment_id, learner_user_id, open_marker),
  KEY idx_aat_learner (learner_user_id, status),
  KEY idx_aat_queue (assignment_id, status, submitted_at),
  KEY idx_aat_deadline (status, deadline_at),
  CONSTRAINT chk_aat_submitted CHECK ((status = 'in_progress') = (submitted_at IS NULL)),
  CONSTRAINT chk_aat_returned CHECK ((status IN ('returned', 'redo_requested')) = (returned_at IS NOT NULL)),
  CONSTRAINT chk_aat_score CHECK (score_pct IS NULL OR score_pct BETWEEN 0 AND 100),
  CONSTRAINT fk_aat_assignment_id FOREIGN KEY (assignment_id) REFERENCES assessment_assignments (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aat_learner_id FOREIGN KEY (learner_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aat_reviewer_id FOREIGN KEY (reviewer_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- item_ref names an item inside the assignment's published version. rubric_scores is criterion -> level.
CREATE TABLE assessment_answers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attempt_id BIGINT UNSIGNED NOT NULL,
  item_ref VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  answer JSON NULL,
  stored_file_id BIGINT UNSIGNED NULL,
  points DECIMAL(7,2) NULL,
  scored_by ENUM('system', 'reviewer') NULL,
  rubric_scores JSON NULL,
  comment_text VARCHAR(2000) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  updated_at DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)),
  PRIMARY KEY (id),
  UNIQUE KEY uq_aan_attempt_item (attempt_id, item_ref),
  UNIQUE KEY uq_aan_stored_file (stored_file_id),
  CONSTRAINT chk_aan_points CHECK (points IS NULL OR points >= 0),
  CONSTRAINT fk_aan_attempt_id FOREIGN KEY (attempt_id) REFERENCES assessment_attempts (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_aan_stored_file_id FOREIGN KEY (stored_file_id) REFERENCES stored_files (id) ON DELETE RESTRICT ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- "Assessed" says how it was reached. Everything recorded before this version came from a practice quiz.
ALTER TABLE user_skills
  ADD COLUMN assessed_by ENUM('practice', 'assignment') NULL AFTER last_assessed_at;
UPDATE user_skills SET assessed_by = 'practice' WHERE verification_status = 'assessed';

-- Practice answers are kept from now on, so a learner can look back at them.
ALTER TABLE skill_check_attempts
  ADD COLUMN answers JSON NULL AFTER passed;

-- The practice quizzes that used to be written into the program code.
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000001', NULL, 'Node.js Backend Fundamentals', 'nodejs-backend', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"node-q1","type":"single","prompt":"Why should an Express route use parameterized SQL queries instead of string concatenation?","points":1,"options":[{"id":"a","text":"To prevent SQL injection by separating query structure from user input"},{"id":"b","text":"To bypass database transactions automatically"},{"id":"c","text":"To disable foreign key constraints during reads"},{"id":"d","text":"To store passwords without hashing"}],"correct":["a"],"explanation":"Review prepared statements and SQL injection prevention in Node.js database gateways."},{"id":"node-q2","type":"single","prompt":"What is the safest behavior when a database transaction fails while writing an audit log?","points":1,"options":[{"id":"a","text":"Ignore the audit error and commit the domain update anyway"},{"id":"b","text":"Roll back the entire transaction so domain state and audit stay consistent"},{"id":"c","text":"Retry the write without checking authorization again"},{"id":"d","text":"Return HTTP 200 with the raw SQL error message"}],"correct":["b"],"explanation":"Review atomic transaction boundaries and fail-closed audit logging patterns."},{"id":"node-q3","type":"single","prompt":"What happens to other requests while a Node.js request handler runs a long synchronous loop?","points":1,"options":[{"id":"a","text":"Each request gets its own thread, so they are not affected"},{"id":"b","text":"Node.js pauses the loop automatically to serve them"},{"id":"c","text":"They wait, because the loop blocks the single event loop thread"},{"id":"d","text":"They are rejected with HTTP 503 by Node.js"}],"correct":["c"],"explanation":"Review the event loop and why CPU-heavy work belongs in worker threads or a separate process."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000001';
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000002', NULL, 'Relational SQL & Data Integrity', 'sql-data-modeling', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"sql-q1","type":"single","prompt":"Which MySQL column type best represents a calendar target date that must not shift across timezones?","points":1,"options":[{"id":"a","text":"VARCHAR(255) storing locale strings"},{"id":"b","text":"DATE"},{"id":"c","text":"FLOAT storing epoch days"},{"id":"d","text":"JSON storing browser timezone offsets"}],"correct":["b"],"explanation":"Review the distinction between calendar DATE values and UTC DATETIME(3) timestamps."},{"id":"sql-q2","type":"single","prompt":"What does a composite UNIQUE index on (owner_user_id, idempotency_key) primarily protect against?","points":1,"options":[{"id":"a","text":"Duplicate writes caused by retried submissions from the same user"},{"id":"b","text":"Missing TLS certificates on the database socket"},{"id":"c","text":"Excessive password lengths"},{"id":"d","text":"Cross-origin cookie leakage"}],"correct":["a"],"explanation":"Review idempotency keys and database-enforced uniqueness under concurrent retries."},{"id":"sql-q3","type":"single","prompt":"Why is ON DELETE RESTRICT commonly chosen for historical review and audit tables?","points":1,"options":[{"id":"a","text":"To speed up full-table scans"},{"id":"b","text":"To prevent silent cascading deletion of audit or verification history"},{"id":"c","text":"To allow NULL foreign keys in non-nullable columns"},{"id":"d","text":"To automatically convert rows to JSON archives"}],"correct":["b"],"explanation":"Review referential integrity choices: RESTRICT vs CASCADE vs SET NULL."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000002';
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000003', NULL, 'Cloud & Security Operations Basics', 'cloud-fundamentals', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"cloud-q1","type":"single","prompt":"What does the principle of least privilege require for an application database account?","points":1,"options":[{"id":"a","text":"Granting SUPER and DROP rights for convenience"},{"id":"b","text":"Granting only the runtime DML privileges the application actually needs"},{"id":"c","text":"Sharing the root credential between migrations and runtime traffic"},{"id":"d","text":"Disabling TLS verification on loopback connections"}],"correct":["b"],"explanation":"Review separation between migration identities and runtime application database accounts."},{"id":"cloud-q2","type":"single","prompt":"Why should structured logs redact secrets, tokens, and private journal content?","points":1,"options":[{"id":"a","text":"To prevent credential compromise and privacy leaks through log sinks"},{"id":"b","text":"To make HTTP status codes return 201 instead of 200"},{"id":"c","text":"To avoid needing Zod request validation"},{"id":"d","text":"To disable CORS origin checks"}],"correct":["a"],"explanation":"Review log redaction allowlists and sensitive-data minimization controls."},{"id":"cloud-q3","type":"single","prompt":"What makes a /healthz endpoint safe for monitoring without leaking internals?","points":1,"options":[{"id":"a","text":"Returning environment variables and stack traces"},{"id":"b","text":"Returning a minimal status payload without secrets, versions, or SQL details"},{"id":"c","text":"Executing schema migrations on every health check"},{"id":"d","text":"Listing all active user emails"}],"correct":["b"],"explanation":"Review safe operational health endpoints and error envelope sanitization."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000003';
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000004', NULL, 'JavaScript Fundamentals', 'demo-javascript', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"js-q1","type":"single","prompt":"What does `const` guarantee for a variable that holds an object?","points":1,"options":[{"id":"a","text":"The variable cannot be reassigned, but the object can still change"},{"id":"b","text":"The object and everything inside it become read-only"},{"id":"c","text":"The object is copied on every use"},{"id":"d","text":"The variable is removed after first use"}],"correct":["a"],"explanation":"Review the difference between a constant binding and an immutable value."},{"id":"js-q2","type":"single","prompt":"Which expression is true in JavaScript?","points":1,"options":[{"id":"a","text":"0 === \\"0\\""},{"id":"b","text":"null === undefined"},{"id":"c","text":"0 == \\"0\\""},{"id":"d","text":"NaN === NaN"}],"correct":["c"],"explanation":"Review loose and strict equality and type conversion."},{"id":"js-q3","type":"single","prompt":"What does an `async` function return?","points":1,"options":[{"id":"a","text":"The plain value, after blocking the program"},{"id":"b","text":"A Promise that settles with the value or the thrown error"},{"id":"c","text":"A callback that must be called manually"},{"id":"d","text":"Nothing until `await` is used"}],"correct":["b"],"explanation":"Review how async functions wrap results in Promises."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000004';
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000005', NULL, 'SQL Query Basics', 'demo-sql', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"sqlb-q1","type":"single","prompt":"Which clause filters rows before they are grouped?","points":1,"options":[{"id":"a","text":"HAVING"},{"id":"b","text":"WHERE"},{"id":"c","text":"ORDER BY"},{"id":"d","text":"LIMIT"}],"correct":["b"],"explanation":"Review the order in which WHERE, GROUP BY and HAVING apply."},{"id":"sqlb-q2","type":"single","prompt":"What does a LEFT JOIN return when a left row has no match on the right?","points":1,"options":[{"id":"a","text":"The row is left out"},{"id":"b","text":"An error"},{"id":"c","text":"The row once, with NULL for the right columns"},{"id":"d","text":"Every right row"}],"correct":["c"],"explanation":"Review inner and outer joins."},{"id":"sqlb-q3","type":"single","prompt":"How do you test whether a column has no value?","points":1,"options":[{"id":"a","text":"column IS NULL"},{"id":"b","text":"column = NULL"},{"id":"c","text":"column == \\"\\""},{"id":"d","text":"column = 0"}],"correct":["a"],"explanation":"Review how NULL behaves in comparisons."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000005';
INSERT INTO assessments (public_id, organization_id, title, skill_code, is_practice, status, draft_content, draft_changed)
VALUES ('5ca1ab1e-0032-4000-8000-000000000006', NULL, 'Automated Testing Basics', 'demo-testing', 1, 'published', '{"instructions":null,"passPct":70,"timeLimitMinutes":null,"showAnswers":true,"items":[{"id":"test-q1","type":"single","prompt":"What is a unit test meant to check?","points":1,"options":[{"id":"a","text":"The whole system through the browser"},{"id":"b","text":"One small piece of behaviour in isolation"},{"id":"c","text":"The speed of the production server"},{"id":"d","text":"The spelling in the documentation"}],"correct":["b"],"explanation":"Review the levels of testing and what each one is for."},{"id":"test-q2","type":"single","prompt":"A test passes even when the code it covers is deleted. What does that show?","points":1,"options":[{"id":"a","text":"The code is very reliable"},{"id":"b","text":"The test does not check that behaviour"},{"id":"c","text":"The test runner is too fast"},{"id":"d","text":"Coverage is complete"}],"correct":["b"],"explanation":"Review how a good test fails when the behaviour breaks."},{"id":"test-q3","type":"single","prompt":"Why should tests not depend on the order they run in?","points":1,"options":[{"id":"a","text":"So each one can be run and trusted on its own"},{"id":"b","text":"So they use less disk space"},{"id":"c","text":"So they can skip assertions"},{"id":"d","text":"So the code compiles faster"}],"correct":["a"],"explanation":"Review test isolation and shared state."}]}', 0);
INSERT INTO assessment_versions (assessment_id, version_no, title, skill_code, content, total_points, needs_reviewer)
SELECT id, 1, title, skill_code, draft_content, 3, 0 FROM assessments WHERE public_id = '5ca1ab1e-0032-4000-8000-000000000006';
