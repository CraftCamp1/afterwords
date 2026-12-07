-- What the summary's engine said each found decision line is, against the decisions that stood then.
-- Only pre-selects a choice; the person still confirms. Gone with the meeting or the decision.
CREATE TABLE decision_judgements (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  match_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('new', 'same', 'changed', 'dropped')),
  decision_id INTEGER REFERENCES decisions(id) ON DELETE CASCADE,
  PRIMARY KEY (meeting_id, match_key),
  CHECK ((kind = 'new') = (decision_id IS NULL))
) WITHOUT ROWID;

CREATE TRIGGER decision_judgements_insert_rev AFTER INSERT ON decision_judgements BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER decision_judgements_delete_rev AFTER DELETE ON decision_judgements BEGIN UPDATE revision SET value = value + 1; END;
