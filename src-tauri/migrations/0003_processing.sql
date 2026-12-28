-- 0003_processing.sql
-- OCR results, user text corrections, QR codes, and durable job queue.

CREATE TABLE IF NOT EXISTS ocr_results (
  screenshot_id TEXT PRIMARY KEY REFERENCES screenshots(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'eng',
  engine_version TEXT NOT NULL DEFAULT '',
  pipeline_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'no_text', 'failed', 'unavailable')),
  raw_text TEXT,
  completed_at INTEGER,
  error_code TEXT
);

CREATE TABLE IF NOT EXISTS text_corrections (
  screenshot_id TEXT PRIMARY KEY REFERENCES screenshots(id) ON DELETE CASCADE,
  corrected_text TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS qr_codes (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT NOT NULL REFERENCES screenshots(id) ON DELETE CASCADE,
  payload_text TEXT NOT NULL,
  payload_type TEXT NOT NULL CHECK (payload_type IN ('url', 'text', 'unknown')),
  symbology TEXT NOT NULL DEFAULT 'qr',
  ordinal INTEGER NOT NULL DEFAULT 0,
  decoder_version TEXT NOT NULL DEFAULT 'v1',
  decoded_at INTEGER NOT NULL,
  UNIQUE (screenshot_id, decoder_version, ordinal)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  screenshot_id TEXT REFERENCES screenshots(id) ON DELETE CASCADE,
  batch_id TEXT,
  kind TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'succeeded', 'failed', 'retry_wait', 'cancelled', 'paused')),
  priority INTEGER NOT NULL DEFAULT 100,
  attempt INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_run_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  generation INTEGER NOT NULL DEFAULT 0,
  safe_error_code TEXT,
  progress REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_runnable
  ON jobs (state, priority ASC, next_run_at ASC);
