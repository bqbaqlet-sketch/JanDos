CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  deletion_key TEXT NOT NULL,
  payload TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS notices_created_at ON notices (created_at DESC);
