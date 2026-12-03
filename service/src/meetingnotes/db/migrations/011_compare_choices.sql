-- The owner's choice per disagreement of a comparison, and updating the combined notes with them.
-- The stored comparison (result_json) is not changed; choices sit beside it. New template kind
-- 'resolve' needs a new CHECK, so templates are rebuilt as in 006 and 009.
CREATE TABLE templates_new (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('summary', 'code', 'combine', 'ask', 'resolve')),
  prompt TEXT NOT NULL
);
INSERT INTO templates_new (id, name, kind, prompt) SELECT id, name, kind, prompt FROM templates;
DROP TABLE templates;
ALTER TABLE templates_new RENAME TO templates;

-- disagreement and claim are positions in result_json's lists; claim NULL means "keep both".
-- A disagreement without a row has no choice yet.
CREATE TABLE comparison_choices (
  comparison_id INTEGER NOT NULL REFERENCES comparisons(id) ON DELETE CASCADE,
  disagreement INTEGER NOT NULL CHECK (disagreement >= 0),
  claim INTEGER CHECK (claim IS NULL OR claim >= 0),
  chosen_at TEXT NOT NULL,
  PRIMARY KEY (comparison_id, disagreement)
);

CREATE TRIGGER comparison_choices_insert_rev AFTER INSERT ON comparison_choices BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER comparison_choices_update_rev AFTER UPDATE ON comparison_choices BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER comparison_choices_delete_rev AFTER DELETE ON comparison_choices BEGIN UPDATE revision SET value = value + 1; END;

-- A version written by applying choices to an earlier version's draft: the comparison it came from,
-- and the choices its draft was written with, as JSON (NULL: none were applied).
ALTER TABLE comparisons ADD COLUMN updated_from_id INTEGER REFERENCES comparisons(id) ON DELETE SET NULL;
ALTER TABLE comparisons ADD COLUMN choices_applied TEXT;

-- A compare job that applies choices instead of comparing: the choices as JSON when it was queued.
ALTER TABLE jobs ADD COLUMN compare_choices TEXT;
