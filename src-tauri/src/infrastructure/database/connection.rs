//! SQLite connection setup enforcing durability and referential integrity pragmas
//! (`foreign_keys = ON`, `WAL`, `synchronous = FULL`, and 5 s busy timeout).

use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

use crate::contracts::{AppError, AppResult};

pub fn open_connection(db_path: &Path) -> AppResult<Connection> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let conn = Connection::open(db_path)?;
    conn.busy_timeout(Duration::from_millis(5000))?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = FULL;
         PRAGMA temp_store = MEMORY;",
    )
    .map_err(|e| AppError::internal(format!("Failed to configure SQLite pragmas: {e}")))?;

    Ok(conn)
}
