-- How many people besides the person were heard in the meeting, when the person said so: speaker
-- labelling then looks for exactly that many voices instead of guessing.
ALTER TABLE meetings ADD COLUMN other_voices INTEGER CHECK (other_voices BETWEEN 1 AND 30);
