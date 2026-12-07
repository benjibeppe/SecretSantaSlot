ALTER TABLE secret_santa_groups ADD COLUMN expires_at INTEGER;
--> statement-breakpoint
CREATE INDEX groups_by_expiration ON secret_santa_groups(expires_at) WHERE expires_at IS NOT NULL;
--> statement-breakpoint
ALTER TABLE secret_santa_groups ADD COLUMN portrait_confirmed_at INTEGER;
