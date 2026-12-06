-- A person added by hand to a meeting has no lines in the transcript, and stays all the same.
ALTER TABLE speakers ADD COLUMN added INTEGER NOT NULL DEFAULT 0;
