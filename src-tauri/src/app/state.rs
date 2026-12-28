//! Shared native application state managed by Tauri.
//!
//! Holds the active SQLite connection and managed library paths behind a `Mutex`.
//! Heavy operations (image decoding, thumbnailing, OCR, dHash) must always release
//! this mutex before performing slow I/O or subprocess work.

use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::infrastructure::filesystem::LibraryPaths;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapConfig {
    pub library_id: String,
    pub library_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryMetadata {
    pub library_id: String,
    pub format_version: i64,
    pub created_at: i64,
}

pub struct ActiveLibrary {
    pub id: String,
    pub paths: LibraryPaths,
    pub conn: Connection,
}

pub struct AppState {
    pub active: Mutex<Option<ActiveLibrary>>,
}

impl AppState {
    pub fn new(initial: Option<ActiveLibrary>) -> Self {
        Self {
            active: Mutex::new(initial),
        }
    }

    pub fn open_path(&self) -> Option<PathBuf> {
        self.active
            .lock()
            .ok()
            .and_then(|g| g.as_ref().map(|lib| lib.paths.root.clone()))
    }
}
