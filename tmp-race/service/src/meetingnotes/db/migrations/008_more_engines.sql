-- Two more summary engines: Claude with the person's own API key, and any OpenAI-compatible service.
DROP TRIGGER meetings_engine_insert;
DROP TRIGGER meetings_engine_update;
CREATE TRIGGER meetings_engine_insert BEFORE INSERT ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;
CREATE TRIGGER meetings_engine_update BEFORE UPDATE OF engine ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;

-- Where a job's text goes (the engine's scheme, host and port), fixed when it is queued. A job whose
-- engine points elsewhere by the time it runs fails instead of sending. NULL: not fixed (older jobs,
-- and jobs that never ask an engine).
ALTER TABLE jobs ADD COLUMN destination TEXT;

-- Who wrote a summary or comparison, as the engine was named and where it sent the text then, so the
-- record stays true after the engine's address changes. NULL on rows written before this.
ALTER TABLE summaries ADD COLUMN engine_display_name TEXT;
ALTER TABLE summaries ADD COLUMN destination TEXT;
ALTER TABLE comparisons ADD COLUMN engine_display_name TEXT;
ALTER TABLE comparisons ADD COLUMN destination TEXT;
