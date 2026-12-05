-- Spaces become rows instead of two fixed names. The three tables that only allowed 'work' and
-- 'personal' are rebuilt to refer to the new table, keeping every row and column.
CREATE TABLE spaces (
  -- What meetings, repos and settings store. Never changes, a rename only changes name.
  key TEXT PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 40),
  name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(trim(name)) > 0),
  -- Where this space's exports go. NULL uses a folder named after the space in the export folder.
  export_dir TEXT,
  created_at TEXT NOT NULL
);
INSERT INTO spaces (key, name, created_at) VALUES
  ('work', 'Work', strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')),
  ('personal', 'Personal', strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now'));
CREATE TRIGGER spaces_insert_rev AFTER INSERT ON spaces BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER spaces_update_rev AFTER UPDATE ON spaces BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER spaces_delete_rev AFTER DELETE ON spaces BEGIN UPDATE revision SET value = value + 1; END;

CREATE TABLE meetings_new (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  language TEXT,
  space TEXT NOT NULL REFERENCES spaces(key),
  status TEXT NOT NULL CHECK (status IN ('recording', 'queued', 'processing', 'done', 'failed')),
  engine TEXT NOT NULL,
  label_speakers INTEGER NOT NULL DEFAULT 0,
  audio_dir TEXT,
  audio_delete_after TEXT,
  audio_deleted_at TEXT,
  duration_ms INTEGER,
  labels_state TEXT CHECK (labels_state IN ('done', 'skipped', 'failed')),
  labels_reason TEXT,
  recorded INTEGER NOT NULL DEFAULT 1 CHECK (recorded IN (0, 1)),
  archived_at TEXT,
  unarchived_at TEXT,
  keep INTEGER NOT NULL DEFAULT 0 CHECK (keep IN (0, 1)),
  created_at TEXT
);
INSERT INTO meetings_new
  SELECT id, title, started_at, ended_at, language, space, status, engine, label_speakers, audio_dir,
         audio_delete_after, audio_deleted_at, duration_ms, labels_state, labels_reason, recorded,
         archived_at, unarchived_at, keep, created_at
  FROM meetings;
DROP TABLE meetings;
ALTER TABLE meetings_new RENAME TO meetings;
CREATE INDEX meetings_by_start ON meetings (started_at);
CREATE INDEX meetings_by_space ON meetings (space);
CREATE TRIGGER meetings_insert_rev AFTER INSERT ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meetings_update_rev AFTER UPDATE ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meetings_delete_rev AFTER DELETE ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meetings_engine_insert BEFORE INSERT ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;
CREATE TRIGGER meetings_engine_update BEFORE UPDATE OF engine ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;

CREATE TABLE repos_new (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  space TEXT NOT NULL REFERENCES spaces(key),
  created_at TEXT NOT NULL,
  index_state TEXT NOT NULL DEFAULT 'new'
    CHECK (index_state IN ('new', 'indexing', 'ready', 'missing', 'failed')),
  -- Why the last run did not finish, safe to show (no file names, no text).
  index_error TEXT,
  -- Written while a run is going. A run whose heartbeat stopped can be taken over.
  index_heartbeat_at TEXT,
  last_indexed_at TEXT,
  -- When a run last changed what the index holds. Matches made before it may be out of date.
  changed_at TEXT,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  -- The repo held more files than are indexed.
  truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  -- Unlinked: hidden everywhere while its index is deleted in batches. The row goes last.
  deleting INTEGER NOT NULL DEFAULT 0 CHECK (deleting IN (0, 1))
);
INSERT INTO repos_new
  SELECT id, path, name, space, created_at, index_state, index_error, index_heartbeat_at,
         last_indexed_at, changed_at, skipped_count, truncated, deleting
  FROM repos;
DROP TABLE repos;
ALTER TABLE repos_new RENAME TO repos;
CREATE TRIGGER repos_insert_rev AFTER INSERT ON repos BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER repos_update_rev AFTER UPDATE OF index_state, last_indexed_at, name, deleting ON repos BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER repos_delete_rev AFTER DELETE ON repos BEGIN UPDATE revision SET value = value + 1; END;

CREATE TABLE code_match_runs_new (
  meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL,
  space TEXT NOT NULL REFERENCES spaces(key),
  computed_at TEXT NOT NULL,
  topic_count INTEGER NOT NULL
);
INSERT INTO code_match_runs_new
  SELECT meeting_id, summary_id, space, computed_at, topic_count FROM code_match_runs;
DROP TABLE code_match_runs;
ALTER TABLE code_match_runs_new RENAME TO code_match_runs;
CREATE TRIGGER code_match_runs_insert_rev AFTER INSERT ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_match_runs_update_rev AFTER UPDATE ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_match_runs_delete_rev AFTER DELETE ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
