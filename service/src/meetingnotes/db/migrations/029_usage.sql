-- One row for each answer a summary engine gave: the tokens it counted and what they cost at the price
-- known then. Holds no meeting text. The rows stay when a meeting is deleted, without the meeting, so
-- the totals stay true.
CREATE TABLE engine_usage (
  id INTEGER PRIMARY KEY,
  created_at TEXT NOT NULL,
  meeting_id INTEGER REFERENCES meetings(id) ON DELETE SET NULL,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  -- The same for all answers of one run of a job, also after the job is gone.
  run TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('summary', 'compare', 'ask', 'code_insights')),
  engine TEXT NOT NULL,
  engine_display_name TEXT,
  model TEXT NOT NULL,
  -- NULL when the service did not say.
  input_tokens INTEGER,
  output_tokens INTEGER,
  -- In US dollars; NULL when the price is not known.
  cost_usd REAL,
  -- Where the cost is from: this app's price list, the service's own answer, an engine on this PC that
  -- charges nothing, or not known.
  cost_basis TEXT NOT NULL CHECK (cost_basis IN ('list', 'reported', 'local', 'unknown'))
);
CREATE INDEX engine_usage_by_time ON engine_usage (created_at);
CREATE INDEX engine_usage_by_meeting ON engine_usage (meeting_id);
CREATE INDEX engine_usage_by_job ON engine_usage (job_id);
CREATE TRIGGER engine_usage_insert_rev AFTER INSERT ON engine_usage BEGIN UPDATE revision SET value = value + 1; END;
