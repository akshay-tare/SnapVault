-- 0006_m4_features.sql
-- Perceptual hash for similar-image duplicate detection and saved smart collections.

ALTER TABLE blobs ADD COLUMN phash TEXT;

CREATE INDEX IF NOT EXISTS idx_blobs_phash ON blobs (phash);

CREATE TABLE IF NOT EXISTS smart_collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  filter_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
