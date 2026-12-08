ALTER TABLE secret_santa_groups ADD COLUMN manager_hash TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX groups_by_manager ON secret_santa_groups(manager_hash);
--> statement-breakpoint
ALTER TABLE participants ADD COLUMN personal_hash TEXT;
--> statement-breakpoint
CREATE TABLE photo_deletions (photo_key TEXT PRIMARY KEY NOT NULL);
--> statement-breakpoint
CREATE TABLE creation_quota (bucket INTEGER PRIMARY KEY, attempts INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE quota_salts (bucket INTEGER PRIMARY KEY, salt TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE network_creation_quota (bucket INTEGER NOT NULL, network TEXT NOT NULL, attempts INTEGER NOT NULL, PRIMARY KEY(bucket, network));
