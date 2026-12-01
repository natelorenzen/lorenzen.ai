-- K4 Negatives D1 schema. Apply with:
--   npx wrangler d1 execute k4-negatives --remote --file=schema.sql
-- One row per unique wrong plaintext, one row per confirmation (a screenshot, or
-- a rejection email the site owner received and added through /admin/add).

CREATE TABLE IF NOT EXISTS candidates (
  plaintext   TEXT PRIMARY KEY,              -- A-Z only, no spaces
  length      INTEGER NOT NULL,
  first_seen  INTEGER NOT NULL,
  last_seen   INTEGER NOT NULL,
  submissions INTEGER NOT NULL DEFAULT 0     -- visible confirmations backing it
);
CREATE INDEX IF NOT EXISTS candidates_recent ON candidates (first_seen DESC);

CREATE TABLE IF NOT EXISTS submissions (
  id           TEXT PRIMARY KEY,             -- s_ + 12 chars
  plaintext    TEXT NOT NULL,
  method       TEXT,                         -- as shown on the screenshot
  attempt_date TEXT,                         -- YYYY-MM-DD as shown on the screenshot
  handle       TEXT,                         -- optional, sanitized
  ocr_match    INTEGER NOT NULL DEFAULT 0,   -- 1 if the screenshot text was read and matched
  source       TEXT NOT NULL DEFAULT 'screenshot',  -- screenshot | owner_email (added by the site owner from the checker's email)
  shot_hash    TEXT UNIQUE,                  -- sha256 of the stored image (NULL for owner_email)
  shot_type    TEXT,
  shot         BLOB,
  flags        INTEGER NOT NULL DEFAULT 0,
  hidden       INTEGER NOT NULL DEFAULT 0,   -- 1 = hidden by flags or admin
  created_at   INTEGER NOT NULL,
  ip_hash      TEXT
);
CREATE INDEX IF NOT EXISTS submissions_plain ON submissions (plaintext, hidden);
CREATE INDEX IF NOT EXISTS submissions_recent ON submissions (hidden, created_at DESC);

CREATE TABLE IF NOT EXISTS flags (
  submission_id TEXT NOT NULL,
  ip_hash       TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  PRIMARY KEY (submission_id, ip_hash)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket     TEXT PRIMARY KEY,
  count      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
