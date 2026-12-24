-- Linked repo folders and their local code index. repos (from 001) was never written to; it is
-- rebuilt for the new columns and CHECKs, keeping any rows. code_insights keeps referring to it.
CREATE TABLE repos_new (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  space TEXT NOT NULL CHECK (space IN ('work', 'personal')),
  created_at TEXT NOT NULL,
  index_state TEXT NOT NULL DEFAULT 'new'
    CHECK (index_state IN ('new', 'indexing', 'ready', 'missing', 'failed')),
  -- Why the last run did not finish; safe to show (no file names, no text).
  index_error TEXT,
  -- Written while a run is going; a run whose heartbeat stopped can be taken over.
  index_heartbeat_at TEXT,
  last_indexed_at TEXT,
  -- When a run last changed what the index holds; matches made before it may be out of date.
  changed_at TEXT,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  -- The repo held more files than are indexed.
  truncated INTEGER NOT NULL DEFAULT 0 CHECK (truncated IN (0, 1)),
  -- Unlinked: hidden everywhere while its index is deleted in batches; the row goes last.
  deleting INTEGER NOT NULL DEFAULT 0 CHECK (deleting IN (0, 1))
);
INSERT INTO repos_new (id, path, name, space, created_at, last_indexed_at)
  SELECT id, path, path, space, strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now'), last_indexed_at FROM repos;
DROP TABLE repos;
ALTER TABLE repos_new RENAME TO repos;

-- path is relative to the repo, with forward slashes.
CREATE TABLE code_files (
  id INTEGER PRIMARY KEY,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  size INTEGER NOT NULL,
  mtime_ns INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  language TEXT,
  UNIQUE (repo_id, path)
);

CREATE TABLE code_symbols (
  id INTEGER PRIMARY KEY,
  file_id INTEGER NOT NULL REFERENCES code_files(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  line INTEGER NOT NULL
);
CREATE INDEX code_symbols_by_file ON code_symbols (file_id, line);

-- terms holds the words of the path and of the symbol names in or around the chunk, split at
-- camelCase and snake_case, which the tokenizer cannot do.
CREATE TABLE code_chunks (
  id INTEGER PRIMARY KEY,
  file_id INTEGER NOT NULL REFERENCES code_files(id) ON DELETE CASCADE,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  terms TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX code_chunks_by_file ON code_chunks (file_id, start_line);

CREATE VIRTUAL TABLE code_chunks_fts USING fts5 (
  terms,
  text,
  content = 'code_chunks',
  content_rowid = 'id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '3 4'
);
CREATE TRIGGER code_chunks_fts_insert AFTER INSERT ON code_chunks BEGIN
  INSERT INTO code_chunks_fts (rowid, terms, text) VALUES (new.id, new.terms, new.text);
END;
CREATE TRIGGER code_chunks_fts_delete AFTER DELETE ON code_chunks BEGIN
  INSERT INTO code_chunks_fts (code_chunks_fts, rowid, terms, text) VALUES ('delete', old.id, old.terms, old.text);
END;
CREATE TRIGGER code_chunks_fts_update AFTER UPDATE OF id, terms, text ON code_chunks BEGIN
  INSERT INTO code_chunks_fts (code_chunks_fts, rowid, terms, text) VALUES ('delete', old.id, old.terms, old.text);
  INSERT INTO code_chunks_fts (rowid, terms, text) VALUES (new.id, new.terms, new.text);
END;

-- The last "Where in the code" run of a meeting: which summary and space it used, and when.
CREATE TABLE code_match_runs (
  meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL,
  space TEXT NOT NULL CHECK (space IN ('work', 'personal')),
  computed_at TEXT NOT NULL,
  topic_count INTEGER NOT NULL
);

-- Only topics with a match strong enough are stored. A repo delete removes its matches.
CREATE TABLE code_matches (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES code_match_runs(meeting_id) ON DELETE CASCADE,
  topic_index INTEGER NOT NULL,
  topic TEXT NOT NULL,
  topic_kind TEXT NOT NULL,
  repo_id INTEGER NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  symbol TEXT,
  symbol_kind TEXT,
  line INTEGER NOT NULL,
  score REAL NOT NULL
);
CREATE INDEX code_matches_by_meeting ON code_matches (meeting_id, topic_index);
CREATE INDEX code_matches_by_repo ON code_matches (repo_id);

CREATE TRIGGER repos_insert_rev AFTER INSERT ON repos BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER repos_update_rev AFTER UPDATE OF index_state, last_indexed_at, name, deleting ON repos BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER repos_delete_rev AFTER DELETE ON repos BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_match_runs_insert_rev AFTER INSERT ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_match_runs_update_rev AFTER UPDATE ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER code_match_runs_delete_rev AFTER DELETE ON code_match_runs BEGIN UPDATE revision SET value = value + 1; END;
