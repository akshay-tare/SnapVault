-- 0005_settings_and_imports.sql
-- Settings, watched folders, import batches, and provenance records.

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS watched_folders (
  id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  recursive INTEGER NOT NULL DEFAULT 0 CHECK (recursive IN (0, 1)),
  created_at INTEGER NOT NULL,
  last_scan_at INTEGER,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL UNIQUE,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('manual', 'watched_folder', 'drop')),
  state TEXT NOT NULL CHECK (state IN ('running', 'completed', 'cancelled', 'failed')),
  discovered_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS import_sources (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  screenshot_id TEXT REFERENCES screenshots(id) ON DELETE SET NULL,
  watched_folder_id TEXT REFERENCES watched_folders(id) ON DELETE SET NULL,
  source_path TEXT NOT NULL,
  source_fingerprint TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted', 'duplicate', 'skipped', 'failed')),
  error_code TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_import_sources_batch
  ON import_sources (batch_id, outcome);
CREATE INDEX IF NOT EXISTS idx_import_sources_screenshot
  ON import_sources (screenshot_id);
