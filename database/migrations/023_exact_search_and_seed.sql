-- 1) The ivfflat index was built with lists = 100 for a table that only
--    holds a few hundred chunks. ivfflat looks in 1 list per query by
--    default, so most queries saw 0-3 chunks instead of the best 8. An
--    exact scan over a table this small takes a few milliseconds and never
--    misses a row.
DROP INDEX IF EXISTS idx_chunks_embedding;

-- 2) Other names people use for a project ("wardrobe app" for Foldd).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS aliases TEXT[] NOT NULL DEFAULT '{}';

-- 3) Remembers which rows came from database/seed/knowledge.json, so a
--    deploy only touches items that changed in the file and an admin edit
--    is kept until the same item is changed there.
CREATE TABLE IF NOT EXISTS seed_records (
  section TEXT NOT NULL,
  item_key TEXT NOT NULL,
  row_id UUID NOT NULL,
  item_hash TEXT NOT NULL,
  seeded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (section, item_key)
);
