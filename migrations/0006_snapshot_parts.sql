-- P9 review F2/F3: a library over ~1 MB is stored as several rows (D1 row limit 2 MB) instead of being skipped.
ALTER TABLE library_snapshots ADD COLUMN parts INTEGER NOT NULL DEFAULT 0;
CREATE TABLE library_snapshot_parts (
  version INTEGER NOT NULL,
  part INTEGER NOT NULL,
  json TEXT NOT NULL,
  PRIMARY KEY (version, part)
);
