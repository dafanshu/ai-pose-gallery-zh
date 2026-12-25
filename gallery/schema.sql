CREATE TABLE IF NOT EXISTS works (
 id TEXT PRIMARY KEY, content_hash TEXT NOT NULL, object_key TEXT NOT NULL,
 title TEXT NOT NULL, category TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('ai','test')),
 state TEXT NOT NULL CHECK(state IN ('pending','published','withdrawn')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS works_public ON works(state,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS works_created ON works(created_at);

CREATE TABLE IF NOT EXISTS gallery_daily_budget (
 day TEXT PRIMARY KEY, image_reads INTEGER NOT NULL DEFAULT 0, object_writes INTEGER NOT NULL DEFAULT 0
);
