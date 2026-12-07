ALTER TABLE secret_santa_groups ADD COLUMN budget TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE secret_santa_groups ADD COLUMN exchange_date TEXT NOT NULL DEFAULT '';
