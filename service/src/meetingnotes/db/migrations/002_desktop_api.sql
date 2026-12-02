-- Summary engine for one job (a redo with another engine); NULL uses the meeting's engine.
ALTER TABLE jobs ADD COLUMN engine TEXT;
-- 'redo' jobs summarize an already processed meeting again; their failure leaves the meeting done.
ALTER TABLE jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'process' CHECK (kind IN ('process', 'redo'));

-- Engine names from a hand-edited settings file: fix the case, else take the default engine.
UPDATE meetings SET engine = lower(trim(engine)) WHERE lower(trim(engine)) IN ('ollama', 'claude');
UPDATE meetings SET engine = 'claude' WHERE engine NOT IN ('ollama', 'claude');
UPDATE jobs SET engine = NULL WHERE engine IS NOT NULL AND engine NOT IN ('ollama', 'claude');

CREATE TRIGGER meetings_engine_insert BEFORE INSERT ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;
CREATE TRIGGER meetings_engine_update BEFORE UPDATE OF engine ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;

CREATE UNIQUE INDEX tags_name_nocase ON tags (name COLLATE NOCASE);
CREATE INDEX meeting_tags_by_tag ON meeting_tags (tag_id);
CREATE INDEX meetings_by_start ON meetings (started_at);
CREATE INDEX jobs_by_meeting ON jobs (meeting_id);
CREATE INDEX summaries_by_meeting ON summaries (meeting_id);

-- Bumped by every change the meeting list shows, in any process, so the interface knows when to
-- refetch. Job progress alone does not bump it.
CREATE TABLE revision (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  value INTEGER NOT NULL
);
INSERT INTO revision (id, value) VALUES (1, 0);

CREATE TRIGGER meetings_insert_rev AFTER INSERT ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meetings_update_rev AFTER UPDATE ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meetings_delete_rev AFTER DELETE ON meetings BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_insert_rev AFTER INSERT ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_update_rev AFTER UPDATE OF step, state ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER jobs_delete_rev AFTER DELETE ON jobs BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER summaries_insert_rev AFTER INSERT ON summaries BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER summaries_delete_rev AFTER DELETE ON summaries BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER tags_insert_rev AFTER INSERT ON tags BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER tags_update_rev AFTER UPDATE ON tags BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER tags_delete_rev AFTER DELETE ON tags BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meeting_tags_insert_rev AFTER INSERT ON meeting_tags BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER meeting_tags_delete_rev AFTER DELETE ON meeting_tags BEGIN UPDATE revision SET value = value + 1; END;
