-- P9.0: one snapshot per library write (the state BEFORE the write). json is compact array-of-arrays, NULL if too large.
CREATE TABLE library_snapshots (
  version INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  word_count INTEGER NOT NULL,
  note TEXT,
  json TEXT
);
