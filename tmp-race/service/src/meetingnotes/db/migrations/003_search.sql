-- One index per source, each reading its text from the source table (external content), so a hit
-- leads straight to its segment, summary or note by rowid. Triggers keep them in step inside the
-- writing transaction, whichever process writes. A meeting delete cascades to the sources, and the
-- delete triggers fire for cascaded rows too. The old search_index was never filled.
DROP TABLE search_index;

CREATE VIRTUAL TABLE segments_fts USING fts5 (
  text,
  content = 'segments',
  content_rowid = 'id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '2 3'
);
CREATE VIRTUAL TABLE summaries_fts USING fts5 (
  body_markdown,
  content = 'summaries',
  content_rowid = 'id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '2 3'
);
CREATE VIRTUAL TABLE notes_fts USING fts5 (
  body_markdown,
  content = 'notes',
  content_rowid = 'meeting_id',
  tokenize = "unicode61 remove_diacritics 0",
  prefix = '2 3'
);

CREATE TRIGGER segments_fts_insert AFTER INSERT ON segments BEGIN
  INSERT INTO segments_fts (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER segments_fts_delete AFTER DELETE ON segments BEGIN
  INSERT INTO segments_fts (segments_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
CREATE TRIGGER segments_fts_update AFTER UPDATE OF id, text ON segments BEGIN
  INSERT INTO segments_fts (segments_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO segments_fts (rowid, text) VALUES (new.id, new.text);
END;

CREATE TRIGGER summaries_fts_insert AFTER INSERT ON summaries BEGIN
  INSERT INTO summaries_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;
CREATE TRIGGER summaries_fts_delete AFTER DELETE ON summaries BEGIN
  INSERT INTO summaries_fts (summaries_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
END;
CREATE TRIGGER summaries_fts_update AFTER UPDATE OF id, body_markdown ON summaries BEGIN
  INSERT INTO summaries_fts (summaries_fts, rowid, body_markdown) VALUES ('delete', old.id, old.body_markdown);
  INSERT INTO summaries_fts (rowid, body_markdown) VALUES (new.id, new.body_markdown);
END;

CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts (rowid, body_markdown) VALUES (new.meeting_id, new.body_markdown);
END;
CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, body_markdown) VALUES ('delete', old.meeting_id, old.body_markdown);
END;
CREATE TRIGGER notes_fts_update AFTER UPDATE OF meeting_id, body_markdown ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, body_markdown) VALUES ('delete', old.meeting_id, old.body_markdown);
  INSERT INTO notes_fts (rowid, body_markdown) VALUES (new.meeting_id, new.body_markdown);
END;

-- Indexes what a version 2 database holds already.
INSERT INTO segments_fts (segments_fts) VALUES ('rebuild');
INSERT INTO summaries_fts (summaries_fts) VALUES ('rebuild');
INSERT INTO notes_fts (notes_fts) VALUES ('rebuild');
