-- Code insights: the summary and the best code matches' snippets sent to the summary engine by a job of
-- the new kind 'code_insights', stored per meeting as versions. The template kind 'code', seeded but
-- never used, becomes 'code_insights'; new kinds need new CHECKs, so templates and jobs are rebuilt as
-- in 009.
CREATE TABLE templates_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'code_insights', 'combine', 'ask', 'resolve')),
  prompt TEXT NOT NULL
);
INSERT INTO templates_new (id, name, kind, prompt)
  SELECT id, name, CASE kind WHEN 'code' THEN 'code_insights' ELSE kind END, prompt FROM templates;
DROP TABLE templates;
ALTER TABLE templates_new RENAME TO templates;

-- The first draft of the default prompt asked for another answer; unless it was edited, the service
-- seeds the new default in its place at its next start.
DELETE FROM templates
 WHERE name = 'Default code insight'
   AND prompt LIKE 'Below are a meeting summary and code snippets found by searching the repo%'
   AND prompt LIKE '%- Mark anything you are unsure about as an assumption.'
   AND length(prompt) = 839;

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
  kind TEXT NOT NULL DEFAULT 'process'
    CHECK (kind IN ('process', 'redo', 'label', 'compare', 'ask', 'code_insights')),
  with_summary INTEGER NOT NULL DEFAULT 0,
  compare_base_id INTEGER,
  compare_base_draft TEXT,
  destination TEXT,
  compare_choices TEXT
);
INSERT INTO jobs_new (id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind,
                      with_summary, compare_base_id, compare_base_draft, destination, compare_choices)
  SELECT id, meeting_id, step, state, progress, error, attempts, created_at, engine, kind,
         with_summary, compare_base_id, compare_base_draft, destination, compare_choices FROM jobs;
DROP TABLE jobs;
ALTER TABLE jobs_new RENAME TO jobs;

CREATE INDEX jobs_by_meeting ON jobs (meeting_id);
CREATE TRIGGER jobs_insert_rev AFTER INSERT ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_update_rev AFTER UPDATE OF step, state ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_delete_rev AFTER DELETE ON jobs BEGIN UPDATE revision SET value = value + 1; END;

-- One version per run. summary_id is the summary it was written from. files_json lists the snippets
-- sent (repo, path, symbol, lines); referenced_json the sent paths the answer names, the only ones
-- shown as links. nothing_found is 1 when the engine found nothing worth saying (NONE). error and note
-- are our own sentences, never the engine's; note says what matched code was not sent. The code_insights table from 001 was never written to.
DROP TABLE code_insights;
CREATE TABLE code_insights (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'done', 'failed')),
  body_markdown TEXT,
  nothing_found INTEGER NOT NULL DEFAULT 0 CHECK (nothing_found IN (0, 1)),
  partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0, 1)),
  files_json TEXT NOT NULL DEFAULT '[]',
  referenced_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  engine TEXT,
  model TEXT,
  engine_display_name TEXT,
  destination TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX code_insights_by_meeting ON code_insights (meeting_id, id);
CREATE INDEX code_insights_by_job ON code_insights (job_id);

CREATE TRIGGER code_insights_insert_rev AFTER INSERT ON code_insights BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_insights_update_rev AFTER UPDATE OF state, job_id ON code_insights BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_insights_delete_rev AFTER DELETE ON code_insights BEGIN UPDATE revision SET value = value + 1; END;
