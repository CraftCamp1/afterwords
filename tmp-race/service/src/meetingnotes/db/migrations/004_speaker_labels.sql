-- How speaker labelling went, and why it was skipped or failed (safe to show: no text, no paths).
ALTER TABLE meetings ADD COLUMN labels_state TEXT CHECK (labels_state IN ('done', 'skipped', 'failed'));
ALTER TABLE meetings ADD COLUMN labels_reason TEXT;

-- A new job kind needs a new CHECK, which SQLite can only get by rebuilding the table. The migration
-- runner turns foreign keys off around this, so dropping the old table cascades to nothing.
CREATE TABLE jobs_new (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed')),
  progress REAL NOT NULL DEFAULT 0,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  engine TEXT,
  kind TEXT NOT NULL DEFAULT 'process' CHECK (kind IN ('process', 'redo', 'label')),
  -- A label job summarizes again only when this is set.
  with_summary INTEGER NOT NULL DEFAULT 0
);
INSERT INTO jobs_new (id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind)
  SELECT id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX jobs_by_meeting ON jobs (meeting_id);
CREATE TRIGGER jobs_insert_rev AFTER INSERT ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_update_rev AFTER UPDATE OF step, state ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_delete_rev AFTER DELETE ON jobs BEGIN UPDATE revision SET value = value + 1; END;
