ALTER TABLE accounts ADD COLUMN google_subject TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS accounts_google_subject ON accounts (google_subject);
