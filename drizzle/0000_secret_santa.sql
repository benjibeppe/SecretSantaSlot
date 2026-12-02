CREATE TABLE event (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  opened INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  budget TEXT NOT NULL DEFAULT '',
  exchange_date TEXT NOT NULL DEFAULT '',
  opening_key TEXT
);
--> statement-breakpoint
INSERT INTO event (id) VALUES (1);
--> statement-breakpoint
CREATE TABLE participants (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  invite_key TEXT UNIQUE NOT NULL,
  photo_key TEXT,
  recipient_id TEXT UNIQUE REFERENCES participants(id),
  trigger_at INTEGER,
  win_at INTEGER,
  phase TEXT NOT NULL DEFAULT 'base',
  base_count INTEGER NOT NULL DEFAULT 0,
  bonus_count INTEGER NOT NULL DEFAULT 0,
  last_result TEXT
);
--> statement-breakpoint
CREATE TABLE spin_results (
  participant_id TEXT NOT NULL REFERENCES participants(id),
  phase TEXT NOT NULL,
  number INTEGER NOT NULL,
  result TEXT NOT NULL,
  PRIMARY KEY (participant_id, phase, number)
);
