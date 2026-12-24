-- Two more places a meeting can be exported to: a Word file and an Obsidian vault. The table is
-- rebuilt because its check listed the targets.
CREATE TABLE exports_new (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  target TEXT NOT NULL CHECK (target IN ('file', 'logseq', 'word', 'obsidian')),
  folder TEXT NOT NULL,
  rel_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  exported_at TEXT NOT NULL,
  UNIQUE (meeting_id, target, folder)
);
INSERT INTO exports_new (id, meeting_id, target, folder, rel_path, sha256, exported_at)
  SELECT id, meeting_id, target, folder, rel_path, sha256, exported_at FROM exports;
DROP TABLE exports;
ALTER TABLE exports_new RENAME TO exports;
