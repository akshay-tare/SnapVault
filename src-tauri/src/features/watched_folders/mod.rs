//! Authorized watched-folder registration and manual rescan helpers.
//!
//! Enforces root separation by rejecting any watch path inside the active managed
//! library folder to prevent endless reimport loops.

pub mod watcher;

use std::path::Path;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::contracts::{AppError, AppResult};
use crate::features::imports::{import_files, ImportBatchResult};
use crate::infrastructure::database::now_unix_ms;
use crate::infrastructure::filesystem::LibraryPaths;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchFolderDto {
    pub id: String,
    pub root_path: String,
    pub enabled: bool,
    pub recursive: bool,
    pub created_at: i64,
    pub last_scan_at: Option<i64>,
    pub status: String,
}

pub fn list_watch_folders(conn: &Connection) -> AppResult<Vec<WatchFolderDto>> {
    let mut stmt = conn.prepare(
        "SELECT id, root_path, enabled, recursive, created_at, last_scan_at, status
         FROM watched_folders
         ORDER BY created_at DESC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(WatchFolderDto {
            id: r.get(0)?,
            root_path: r.get(1)?,
            enabled: r.get::<_, i64>(2)? != 0,
            recursive: r.get::<_, i64>(3)? != 0,
            created_at: r.get(4)?,
            last_scan_at: r.get(5)?,
            status: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn add_watch_folder(
    conn: &Connection,
    lib_paths: &LibraryPaths,
    root_path: &str,
    recursive: bool,
) -> AppResult<WatchFolderDto> {
    let trimmed = root_path.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Watch folder path cannot be empty."));
    }
    let path = Path::new(trimmed);
    if !path.is_dir() {
        return Err(AppError::invalid_input("Selected watch folder does not exist."));
    }
    if lib_paths.is_inside_root(path) {
        return Err(AppError::path_not_allowed(
            "Cannot watch a folder inside the managed SnapVault library.",
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO watched_folders (id, root_path, enabled, recursive, created_at, status)
         VALUES (?1, ?2, 1, ?3, ?4, 'active')",
        params![id, trimmed, if recursive { 1 } else { 0 }, now],
    )?;

    Ok(WatchFolderDto {
        id,
        root_path: trimmed.to_string(),
        enabled: true,
        recursive,
        created_at: now,
        last_scan_at: None,
        status: "active".to_string(),
    })
}

pub fn remove_watch_folder(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM watched_folders WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn rescan_watch_folder(
    conn: &mut Connection,
    lib_paths: &LibraryPaths,
    id: &str,
) -> AppResult<ImportBatchResult> {
    let root_path: String = conn.query_row(
        "SELECT root_path FROM watched_folders WHERE id = ?1",
        params![id],
        |r| r.get(0),
    )?;
    let res = import_files(conn, lib_paths, &[root_path], "watched_folder")?;
    conn.execute(
        "UPDATE watched_folders SET last_scan_at = ?1, status = 'active' WHERE id = ?2",
        params![now_unix_ms(), id],
    )?;
    Ok(res)
}
