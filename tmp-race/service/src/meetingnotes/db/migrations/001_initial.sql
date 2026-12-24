CREATE TABLE meetings (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  language TEXT,
  space TEXT NOT NULL CHECK (space IN ('work', 'personal')),
  status TEXT NOT NULL CHECK (status IN ('recording', 'queued', 'processing', 'done', 'failed')),
  engine TEXT NOT NULL,
  label_speakers INTEGER NOT NULL DEFAULT 0,
  audio_dir TEXT,
  audio_delete_after TEXT,
  audio_deleted_at TEXT,
  duration_ms INTEGER
);

CREATE TABLE speakers (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  display_name TEXT,
  is_me INTEGER NOT NULL DEFAULT 0,
  UNIQUE (meeting_id, label)
);

CREATE TABLE segments (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker_id INTEGER REFERENCES speakers(id) ON DELETE SET NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  text TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('mic', 'system'))
);
CREATE INDEX segments_by_meeting ON segments (meeting_id, start_ms);

CREATE TABLE notes (
  meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  body_markdown TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT
);

CREATE TABLE meeting_tags (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (meeting_id, tag_id)
);

CREATE TABLE templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'code')),
  prompt TEXT NOT NULL
);

CREATE TABLE action_items (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  owner TEXT,
  done INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE repos (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  space TEXT NOT NULL CHECK (space IN ('work', 'personal')),
  last_indexed_at TEXT
);

CREATE TABLE code_insights (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  body_markdown TEXT NOT NULL,
  file_refs TEXT NOT NULL
);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'done', 'failed')),
  progress REAL NOT NULL DEFAULT 0,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE summaries (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,
  model TEXT NOT NULL,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  body_markdown TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE job_step_runs (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  started_at TEXT NOT NULL,
  seconds REAL NOT NULL
);

CREATE TABLE words (
  word TEXT PRIMARY KEY
);

CREATE VIRTUAL TABLE search_index USING fts5 (
  meeting_id UNINDEXED,
  source UNINDEXED,
  text,
  tokenize = "unicode61 remove_diacritics 0"
);
