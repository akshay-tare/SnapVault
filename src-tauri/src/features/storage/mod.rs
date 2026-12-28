//! Managed library storage accounting and rebuildable thumbnail cache management.
//!
//! Distinguishes deduplicated original blob bytes from rebuildable WebP thumbnails
//! and the SQLite database/FTS5 index. Clearing thumbnails never touches originals.

use std::path::Path;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::contracts::AppResult;
use crate::infrastructure::filesystem::LibraryPaths;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageUsageDto {
    pub managed_blob_bytes: i64,
    pub thumbnail_bytes: i64,
    pub database_bytes: i64,
    pub trash_count: i64,
    pub total_screenshots: i64,
}

fn dir_size_bytes(path: &Path) -> i64 {
    if !path.exists() {
        return 0;
    }
    let mut total = 0i64;
    if let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                total = total.saturating_add(entry.metadata().map(|m| m.len() as i64).unwrap_or(0));
            } else if p.is_dir() {
                total = total.saturating_add(dir_size_bytes(&p));
            }
        }
    }
    total
}

pub fn get_storage_usage(conn: &Connection, paths: &LibraryPaths) -> AppResult<StorageUsageDto> {
    let managed_blob_bytes: i64 = conn.query_row(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM blobs WHERE state = 'ready'",
        [],
        |r| r.get(0),
    )?;
    let trash_count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NOT NULL",
        [],
        |r| r.get(0),
    )?;
    let total_screenshots: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let thumbnail_bytes = dir_size_bytes(&paths.thumbnails_dir());
    let database_bytes = dir_size_bytes(&paths.database_dir());

    Ok(StorageUsageDto {
        managed_blob_bytes,
        thumbnail_bytes,
        database_bytes,
        trash_count,
        total_screenshots,
    })
}

pub fn clear_thumbnail_cache(paths: &LibraryPaths) -> AppResult<i64> {
    let thumb_dir = paths.thumbnails_dir();
    let freed = dir_size_bytes(&thumb_dir);
    if thumb_dir.exists() && paths.is_inside_root(&thumb_dir) {
        let _ = std::fs::remove_dir_all(&thumb_dir);
        std::fs::create_dir_all(&thumb_dir)?;
    }
    Ok(freed)
}
