-- The engine that used a subscription sign-in is gone. Meetings and jobs on it move to the engine
-- with the person's own API key. What it wrote keeps its name and destination as they were then.
DROP TRIGGER meetings_engine_insert;
DROP TRIGGER meetings_engine_update;
UPDATE meetings SET engine = 'claude_api' WHERE engine = 'claude';
CREATE TRIGGER meetings_engine_insert BEFORE INSERT ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;
CREATE TRIGGER meetings_engine_update BEFORE UPDATE OF engine ON meetings
WHEN NEW.engine NOT IN ('ollama', 'claude_api', 'openai')
BEGIN SELECT RAISE(ABORT, 'unknown summary engine'); END;

-- A job not yet run would otherwise be refused: its destination no longer matches its engine. A job
-- without an engine of its own uses the meeting's, so it is matched on its destination.
UPDATE jobs SET destination = 'https://api.anthropic.com:443'
WHERE destination = 'claude-code' AND state IN ('queued', 'running');
UPDATE jobs SET engine = 'claude_api' WHERE engine = 'claude';

UPDATE summaries SET engine_display_name = coalesce(engine_display_name, 'Claude (Claude Code sign-in)'),
  engine = 'claude_api' WHERE engine = 'claude';
UPDATE comparisons SET engine_display_name = coalesce(engine_display_name, 'Claude (Claude Code sign-in)'),
  engine = 'claude_api' WHERE engine = 'claude';
UPDATE questions SET engine_display_name = coalesce(engine_display_name, 'Claude (Claude Code sign-in)'),
  engine = 'claude_api' WHERE engine = 'claude';
UPDATE code_insights SET engine_display_name = coalesce(engine_display_name, 'Claude (Claude Code sign-in)'),
  engine = 'claude_api' WHERE engine = 'claude';
