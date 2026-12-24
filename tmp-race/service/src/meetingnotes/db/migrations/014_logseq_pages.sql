-- The page each meeting was exported to in a Logseq database graph, per graph name. The app's blocks
-- sit under one root block that the app owns; a re-export replaces only that block's children.
-- root_uuid is NULL between creating the page and adding that block.
CREATE TABLE logseq_pages (
  meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  graph TEXT NOT NULL,
  page_uuid TEXT NOT NULL,
  page_name TEXT NOT NULL,
  root_uuid TEXT,
  exported_at TEXT NOT NULL,
  PRIMARY KEY (meeting_id, graph)
);
