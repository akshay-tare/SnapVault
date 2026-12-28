-- 0001_initial_library.sql
-- Authoritative library metadata, content-addressed blobs, and screenshots.

CREATE TABLE IF NOT EXISTS library_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blobs (
  hash TEXT PRIMARY KEY,
  relative_path TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  state TEXT NOT NULL CHECK (state IN ('ready', 'pending_delete')),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS screenshots (
  id TEXT PRIMARY KEY,
  blob_hash TEXT NOT NULL REFERENCES blobs(hash) ON DELETE RESTRICT,
  filename TEXT NOT NULL,
  format TEXT NOT NULL,
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  imported_at INTEGER NOT NULL,
  captured_at INTEGER,
  capture_source TEXT,
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_screenshots_live_imported
  ON screenshots (deleted_at, imported_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_screenshots_blob_hash
  ON screenshots (blob_hash);
CREATE INDEX IF NOT EXISTS idx_screenshots_live_favorite
  ON screenshots (deleted_at, favorite, imported_at DESC);
