-- Contact submissions (reserved range 0200-0299).
-- Rows hold the visitor's name, email, and message. The daily job retries
-- notification email, then deletes rows older than the retention window.

CREATE TABLE contact_submissions (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  subject       TEXT,
  message       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'archived', 'spam')),
  email_status  TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'sent', 'failed')),
  email_error   TEXT,
  visitor_hash  TEXT,
  created_at    TEXT NOT NULL
);

CREATE INDEX idx_contact_created ON contact_submissions (created_at);

CREATE INDEX idx_contact_email_queue ON contact_submissions (email_status, created_at);
