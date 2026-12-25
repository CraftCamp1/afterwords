-- The lines of the summary whose every word is in the action items list, as JSON [[start, end], ...], decided when
-- the items are taken. The interface leaves these out of the summary. Working them out from the summary later
-- could name a line whose task never came into the list. Empty until the items are taken again.
ALTER TABLE action_item_runs ADD COLUMN listed_lines TEXT;
