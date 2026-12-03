-- Retention: archive or delete meetings older than a chosen number of days (settings
-- archive_after_days and delete_after_days, both off by default). Nothing here depends on the file's
-- number, so it can be renumbered when another migration takes 012 first.

-- Set while the meeting is archived: left out of the meeting list and open action items, kept in full.
ALTER TABLE meetings ADD COLUMN archived_at TEXT;
-- Set when the person un-archives by hand; the archive rule then leaves the meeting alone.
ALTER TABLE meetings ADD COLUMN unarchived_at TEXT;
-- Never archived or deleted by a rule.
ALTER TABLE meetings ADD COLUMN keep INTEGER NOT NULL DEFAULT 0 CHECK (keep IN (0, 1));
-- When the row was made. Age counts from the later of this and started_at, so a meeting made today
-- with an old start (an import, a back-dated note) is not taken by a rule. Rows made before this
-- version have no better value than their start.
ALTER TABLE meetings ADD COLUMN created_at TEXT;
UPDATE meetings SET created_at = started_at;

-- One row per run of the rules: counts only, never titles. reason is a short safe sentence part.
CREATE TABLE retention_runs (
  id INTEGER PRIMARY KEY,
  ran_at TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN (
    'done', 'skipped_recording', 'copy_failed', 'skipped_clock', 'skipped_too_many', 'error'
  )),
  archived INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  -- skipped_too_many: how many the delete rule would have taken, of how many meetings.
  would_delete INTEGER,
  meeting_count INTEGER,
  reason TEXT
);
