CREATE TABLE secret_santa_groups (
  code TEXT PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE participants ADD COLUMN group_code TEXT REFERENCES secret_santa_groups(code);
--> statement-breakpoint
ALTER TABLE participants ADD COLUMN nickname_key TEXT;
--> statement-breakpoint
ALTER TABLE participants ADD COLUMN claim_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX participants_group_nickname ON participants(group_code, nickname_key);
--> statement-breakpoint
CREATE UNIQUE INDEX participants_group_claim ON participants(group_code, claim_key);
