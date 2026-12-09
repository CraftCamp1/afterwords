-- A series can be a standup: its meetings then list each person's updates (done, next, blocker),
-- and the ones the person confirms go into the standup log. Both go with their meeting.
ALTER TABLE series ADD COLUMN kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('other', 'standup'));

-- What the engine found in the meeting, until the person adds it to the log or it is found again.
CREATE TABLE standup_found (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  person TEXT NOT NULL,
  part TEXT NOT NULL CHECK (part IN ('done', 'next', 'blocker')),
  text TEXT NOT NULL,
  PRIMARY KEY (meeting_id, position)
) WITHOUT ROWID;

CREATE TABLE standup_entries (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  person TEXT NOT NULL,
  part TEXT NOT NULL CHECK (part IN ('done', 'next', 'blocker')),
  text TEXT NOT NULL,
  said_on TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX standup_entries_by_meeting ON standup_entries (meeting_id);

CREATE TRIGGER standup_found_insert_rev AFTER INSERT ON standup_found BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER standup_found_delete_rev AFTER DELETE ON standup_found BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER standup_entries_insert_rev AFTER INSERT ON standup_entries BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER standup_entries_delete_rev AFTER DELETE ON standup_entries BEGIN UPDATE revision SET value = value + 1; END;
