-- Questions about one meeting, each answered by a job of the new kind 'ask'. New kinds need new
-- CHECKs, so jobs and templates are rebuilt as in 006.
CREATE TABLE templates_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'code', 'combine', 'ask')),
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
  kind TEXT NOT NULL DEFAULT 'process' CHECK (kind IN ('process', 'redo', 'label', 'compare', 'ask')),
  with_summary INTEGER NOT NULL DEFAULT 0,
  compare_base_id INTEGER,
  compare_base_draft TEXT,
  destination TEXT
);
INSERT INTO jobs_new (id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind,
                      with_summary, compare_base_id, compare_base_draft, destination)
  SELECT id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind,
         with_summary, compare_base_id, compare_base_draft, destination FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX jobs_by_meeting ON jobs (meeting_id);
CREATE TRIGGER jobs_insert_rev AFTER INSERT ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_update_rev AFTER UPDATE OF step, state ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_delete_rev AFTER DELETE ON jobs BEGIN UPDATE revision SET value = value + 1; END;

-- The thread of questions, oldest first. The engine fields are written with the answer, as for
-- summaries. citations_json is a list of segment ids, checked against the transcript; partial is 1
-- when only parts of a long transcript were sent. error is our own sentence, never the engine's.
CREATE TABLE questions (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  question TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'answered', 'failed')),
  answer_markdown TEXT,
  citations_json TEXT NOT NULL DEFAULT '[]',
  partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0, 1)),
  error TEXT,
  engine TEXT,
  model TEXT,
  engine_display_name TEXT,
  destination TEXT,
  created_at TEXT NOT NULL,
  answered_at TEXT
);
CREATE INDEX questions_by_meeting ON questions (meeting_id, id);
CREATE INDEX questions_by_job ON questions (job_id);

CREATE TRIGGER questions_insert_rev AFTER INSERT ON questions BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER questions_update_rev AFTER UPDATE OF state, job_id ON questions BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER questions_delete_rev AFTER DELETE ON questions BEGIN UPDATE revision SET value = value + 1; END;
