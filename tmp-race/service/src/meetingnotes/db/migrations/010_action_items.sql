-- Action items taken from each meeting's latest summary, tickable and editable. action_items (from
-- 001) was never written to; it is rebuilt for the new columns, keeping any rows as hand-made items.
-- The items of existing summaries are filled in by the service at its next start
-- (store.backfill_action_items), since the summary is read by Python code, not SQL.
CREATE TABLE action_items_new (
  id INTEGER PRIMARY KEY,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  task TEXT NOT NULL,
  owner TEXT,
  -- As the summary or the person wrote it; due_date only when that names a clear day (YYYY-MM-DD).
  due_text TEXT,
  due_date TEXT,
  -- due_date was worked out from the meeting's day ("Friday", "next week").
  due_approximate INTEGER NOT NULL DEFAULT 0 CHECK (due_approximate IN (0, 1)),
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  done_at TEXT,
  source TEXT NOT NULL CHECK (source IN ('summary', 'manual')),
  -- The summary version the item was last found in.
  summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL,
  -- The task as found in the summary, normalised; how a redone summary finds the same item again.
  match_key TEXT,
  -- Task, owner or due changed by the person: a new summary never changes or removes the item.
  edited INTEGER NOT NULL DEFAULT 0 CHECK (edited IN (0, 1)),
  -- 0 when the latest summary no longer has the item (kept because it was done or edited).
  in_summary INTEGER NOT NULL DEFAULT 1 CHECK (in_summary IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO action_items_new (id, meeting_id, position, task, owner, done, source, in_summary, created_at,
                              updated_at)
  SELECT id, meeting_id, id, text, owner, CASE WHEN done THEN 1 ELSE 0 END, 'manual', 0,
         strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now'), strftime('%Y-%m-%dT%H:%M:%S+00:00', 'now')
    FROM action_items;
DROP TABLE action_items;
ALTER TABLE action_items_new RENAME TO action_items;

CREATE INDEX action_items_by_meeting ON action_items (meeting_id, position);
CREATE INDEX action_items_by_due ON action_items (done, due_date);

-- Which summary version a meeting's items were last taken from; a meeting whose latest summary is
-- newer (or has no row) is taken again at the next start.
CREATE TABLE action_item_runs (
  meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL,
  extracted_at TEXT NOT NULL
);

CREATE TRIGGER action_items_insert_rev AFTER INSERT ON action_items BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER action_items_update_rev AFTER UPDATE ON action_items BEGIN UPDATE revision SET value = value + 1; END;
CREATE TRIGGER action_items_delete_rev AFTER DELETE ON action_items BEGIN UPDATE revision SET value = value + 1; END;
