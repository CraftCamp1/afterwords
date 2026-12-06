-- The decision log: meetings belong to a series, and each decision of a series has a history of
-- versions, one for every meeting that agreed, changed or dropped it.
CREATE TABLE series (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL
);

ALTER TABLE meetings ADD COLUMN series_id INTEGER REFERENCES series(id) ON DELETE SET NULL;
CREATE INDEX meetings_by_series ON meetings (series_id);

CREATE TABLE decisions (
  id INTEGER PRIMARY KEY,
  series_id INTEGER NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  -- Counted per series: what people see as D-14.
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  -- The kind of its newest version.
  status TEXT NOT NULL CHECK (status IN ('agreed', 'changed', 'dropped')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (series_id, number)
);

CREATE TABLE decision_versions (
  id INTEGER PRIMARY KEY,
  decision_id INTEGER NOT NULL REFERENCES decisions(id) ON DELETE CASCADE,
  -- Null once the meeting is deleted; the day stays.
  meeting_id INTEGER REFERENCES meetings(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('agreed', 'changed', 'dropped')),
  text TEXT NOT NULL,
  person TEXT,
  decided_on TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX decision_versions_by_decision ON decision_versions (decision_id, decided_on, id);
CREATE INDEX decision_versions_by_meeting ON decision_versions (meeting_id);

-- What the person said about a decision found in a meeting's text, so it is not asked again.
CREATE TABLE decision_candidates (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  match_key TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('recorded', 'same', 'ignored')),
  version_id INTEGER REFERENCES decision_versions(id) ON DELETE CASCADE,
  PRIMARY KEY (meeting_id, match_key)
);

CREATE TRIGGER series_insert_rev AFTER INSERT ON series BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER series_update_rev AFTER UPDATE ON series BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER series_delete_rev AFTER DELETE ON series BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER decision_versions_insert_rev AFTER INSERT ON decision_versions BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER decision_versions_delete_rev AFTER DELETE ON decision_versions BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER decision_candidates_insert_rev AFTER INSERT ON decision_candidates BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER decision_candidates_delete_rev AFTER DELETE ON decision_candidates BEGIN UPDATE revision SET value = value + 1; END;
