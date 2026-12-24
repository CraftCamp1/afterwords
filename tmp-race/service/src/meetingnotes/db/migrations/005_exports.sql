-- Where each meeting was last exported in each folder, with a hash of the bytes written, so a
-- re-export replaces that file only while it is still exactly what the app wrote.
CREATE TABLE exports (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  target TEXT NOT NULL CHECK (target IN ('file', 'logseq')),
  folder TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  exported_at TEXT NOT NULL,
  UNIQUE (meeting_id, target, folder)
);
