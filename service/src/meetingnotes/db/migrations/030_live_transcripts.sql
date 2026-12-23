-- How far a recording is transcribed while it runs. The lines themselves are in segments. The row goes
-- when the recording's transcription is finished, or when it starts again from the beginning.
CREATE TABLE live_transcripts (
  meeting_id INTEGER PRIMARY KEY REFERENCES meetings(id) ON DELETE CASCADE,
  -- off: given up for this recording, the rest is transcribed after it.
  state TEXT NOT NULL DEFAULT 'on' CHECK (state IN ('on', 'off')),
  mic_ms INTEGER NOT NULL DEFAULT 0,
  system_ms INTEGER NOT NULL DEFAULT 0,
  -- 1 while the speech model runs: still set when the worker starts, the model ended the last one.
  busy INTEGER NOT NULL DEFAULT 0
);
