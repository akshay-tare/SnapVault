-- 0004_search_index.sql
-- Derived FTS5 full-text search index with explicit rowid mapping.

CREATE TABLE IF NOT EXISTS screenshot_search_map (
  rowid INTEGER PRIMARY KEY AUTOINCREMENT,
  screenshot_id TEXT NOT NULL UNIQUE REFERENCES screenshots(id) ON DELETE CASCADE
);

CREATE VIRTUAL TABLE IF NOT EXISTS screenshot_search USING fts5(
  screenshot_id UNINDEXED,
  filename,
  folder_label,
  tags_text,
  category_text,
  note_text,
  raw_ocr_text,
  corrected_text,
  tokenize = 'unicode61'
);
