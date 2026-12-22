-- A "Speaker N" that is no longer a speaker of its own, because it was made one with someone else, and
-- who it is now. Summaries and action items keep the label they were written with; names are put in
-- when they are read, so a later rename reaches them too.
CREATE TABLE speaker_aliases (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  speaker_id INTEGER NOT NULL REFERENCES speakers(id) ON DELETE CASCADE,
  PRIMARY KEY (meeting_id, label)
) WITHOUT ROWID;
CREATE INDEX speaker_aliases_by_speaker ON speaker_aliases (speaker_id);
