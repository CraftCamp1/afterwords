-- Spaces are no longer offered: a space that holds meetings becomes a tag of the same name on them,
-- and every meeting and repo moves into one space, hidden from now on: Personal, the usual default,
-- else the first. The other rows stay, unused.
INSERT INTO tags (name)
  SELECT s.name FROM spaces s
  WHERE EXISTS (SELECT 1 FROM meetings m WHERE m.space = s.key)
    AND NOT EXISTS (SELECT 1 FROM tags t WHERE lower(t.name) = lower(s.name));

INSERT OR IGNORE INTO meeting_tags (meeting_id, tag_id)
  SELECT m.id, t.id FROM meetings m
  JOIN spaces s ON s.key = m.space
  JOIN tags t ON lower(t.name) = lower(s.name);

UPDATE meetings SET space = (SELECT key FROM spaces ORDER BY key <> 'personal', created_at, rowid LIMIT 1);
-- changed_at: matches made in one space did not see the repos of the others.
UPDATE repos SET changed_at = strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')
  WHERE space <> (SELECT key FROM spaces ORDER BY key <> 'personal', created_at, rowid LIMIT 1);
UPDATE repos SET space = (SELECT key FROM spaces ORDER BY key <> 'personal', created_at, rowid LIMIT 1);
UPDATE code_match_runs SET space = (SELECT key FROM spaces ORDER BY key <> 'personal', created_at, rowid LIMIT 1);
-- Exports go straight into the export folder now, not a folder per space.
UPDATE spaces SET export_dir = NULL;
