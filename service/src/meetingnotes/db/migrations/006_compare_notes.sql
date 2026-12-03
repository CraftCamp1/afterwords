-- 0 for a meeting made without a recording (notes only): no audio, no transcript, no process job.
ALTER TABLE meetings ADD COLUMN recorded INTEGER NOT NULL DEFAULT 1 CHECK (recorded IN (0, 1));

-- Notes other people wrote about a meeting. Their own table, so the owner's note (one row per
-- meeting, keyed by meeting id) and everything built on it stay as they are.
CREATE TABLE other_notes (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX other_notes_by_meeting ON other_notes (meeting_id, id);

-- New kinds need new CHECKs, which SQLite can only get by rebuilding the table. The migration
-- runner turns foreign keys off around this, so dropping the old tables cascades to nothing.
CREATE TABLE templates_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'code', 'combine')),
  prompt TEXT NOT NULL
);
INSERT INTO templates_new (id, name, kind, prompt) SELECT id, name, kind, prompt FROM templates;
DROP TABLE templates;
ALTER TABLE templates_new RENAME TO templates;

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
  kind TEXT NOT NULL DEFAULT 'process' CHECK (kind IN ('process', 'redo', 'label', 'compare')),
  with_summary INTEGER NOT NULL DEFAULT 0,
  -- A compare job: the latest comparison when it was queued and a hash of its draft then. A draft
  -- changed after that makes the job fail instead of putting a new version over the edit.
  compare_base_id INTEGER,
  compare_base_draft TEXT
);
INSERT INTO jobs_new (id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind, with_summary)
  SELECT id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind, with_summary FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX jobs_by_meeting ON jobs (meeting_id);
CREATE TRIGGER jobs_insert_rev AFTER INSERT ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_update_rev AFTER UPDATE OF step, state ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_delete_rev AFTER DELETE ON jobs BEGIN UPDATE revision SET value = value + 1; END;

-- One row per compare run, kept like summary versions. result_json is the comparison after
-- validation; generated_markdown the combined draft as written by the model, body_markdown the draft
-- as the owner last saved it (equal until edited).
CREATE TABLE comparisons (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  engine TEXT NOT NULL,
  model TEXT NOT NULL,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  result_json TEXT NOT NULL,
  generated_markdown TEXT NOT NULL,
  body_markdown TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at TEXT,
  -- Hash of the notes the run compared, to tell when they changed since.
  notes_hash TEXT
);
CREATE INDEX comparisons_by_meeting ON comparisons (meeting_id);

CREATE TRIGGER other_notes_insert_rev AFTER INSERT ON other_notes BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER other_notes_delete_rev AFTER DELETE ON other_notes BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER comparisons_insert_rev AFTER INSERT ON comparisons BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER comparisons_delete_rev AFTER DELETE ON comparisons BEGIN UPDATE revision SET value = value + 1; END;

-- Searchable like the other sources (see 003).
CREATE VIRTUAL TABLE other_notes_fts USING fts5 (
  body_markdown,
  content = 'other_notes',
  content_rowid = 'id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '2 3'
);
CREATE VIRTUAL TABLE comparisons_fts USING fts5 (
  body_markdown,
  content = 'comparisons',
  content_rowid = 'id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '2 3'
);

CREATE TRIGGER other_notes_fts_insert AFTER INSERT ON other_notes BEGIN
  INSERT INTO other_notes_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;
CREATE TRIGGER other_notes_fts_delete AFTER DELETE ON other_notes BEGIN
  INSERT INTO other_notes_fts (other_notes_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
END;
CREATE TRIGGER other_notes_fts_update AFTER UPDATE OF id, body_markdown ON other_notes BEGIN
  INSERT INTO other_notes_fts (other_notes_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
  INSERT INTO other_notes_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;

CREATE TRIGGER comparisons_fts_insert AFTER INSERT ON comparisons BEGIN
  INSERT INTO comparisons_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;
CREATE TRIGGER comparisons_fts_delete AFTER DELETE ON comparisons BEGIN
  INSERT INTO comparisons_fts (comparisons_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
END;
CREATE TRIGGER comparisons_fts_update AFTER UPDATE OF id, body_markdown ON comparisons BEGIN
  INSERT INTO comparisons_fts (comparisons_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
  INSERT INTO comparisons_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;
