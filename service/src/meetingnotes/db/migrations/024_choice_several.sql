-- Several claims of a disagreement kept open, the rest left out: their positions as a JSON list.
-- NULL with claim NULL is still "keep all".
ALTER TABLE comparison_choices ADD COLUMN picked TEXT;
