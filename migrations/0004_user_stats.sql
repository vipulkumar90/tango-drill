-- P9.4: one validated JSON blob per user (daily counts, settings, stamps, achievements).
CREATE TABLE user_stats (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
