-- Pictures pasted into a meeting's notes. Kept in the database, so a backup holds them and deleting
-- the meeting removes them.
CREATE TABLE note_pictures (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX note_pictures_by_meeting ON note_pictures (meeting_id, id);

CREATE TRIGGER note_pictures_insert_rev AFTER INSERT ON note_pictures BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER note_pictures_delete_rev AFTER DELETE ON note_pictures BEGIN UPDATE revision SET value = value + 1; END;
