-- A version's kind can be corrected afterwards; other windows must hear of it like of any change.
CREATE TRIGGER decision_versions_update_rev AFTER UPDATE ON decision_versions BEGIN UPDATE revision SET value = value + 1; END;
