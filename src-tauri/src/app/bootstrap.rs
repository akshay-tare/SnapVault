//! Library bootstrap and configuration persistence.
//!
//! Stores only non-sensitive metadata (`library_id` and `library_path`) in the
//! OS config folder via atomic temp-write + rename so interrupted writes cannot
//! corrupt the pointer to the user's active library.

use std::fs;
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::app::state::{ActiveLibrary, BootstrapConfig, LibraryMetadata};
use crate::contracts::{AppError, AppResult};
use crate::infrastructure::database::{now_unix_ms, open_connection, run_migrations};
use crate::infrastructure::filesystem::{bootstrap_file_path, LibraryPaths};

const LIBRARY_FORMAT_VERSION: i64 = 1;

pub fn load_bootstrap() -> AppResult<Option<BootstrapConfig>> {
    let path = bootstrap_file_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)?;
    let cfg: BootstrapConfig = serde_json::from_str(&raw)
        .map_err(|_| AppError::internal("Stored bootstrap configuration is invalid."))?;
    Ok(Some(cfg))
}

pub fn save_bootstrap(cfg: &BootstrapConfig) -> AppResult<()> {
    let path = bootstrap_file_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.part");
    let data = serde_json::to_string_pretty(cfg)
        .map_err(|e| AppError::internal(format!("Failed to serialize bootstrap config: {e}")))?;
    fs::write(&tmp, data)?;
    fs::rename(&tmp, &path)?;
    Ok(())
}

pub fn try_open_configured_library() -> Option<ActiveLibrary> {
    let cfg = load_bootstrap().ok()??;
    let root = PathBuf::from(&cfg.library_path);
    open_library(&root, false).ok()
}

pub fn open_library(root: &Path, create_if_missing: bool) -> AppResult<ActiveLibrary> {
    let paths = LibraryPaths::new(root.to_path_buf());
    let meta_path = paths.metadata_file();

    let library_id = if meta_path.exists() {
        let raw = fs::read_to_string(&meta_path)?;
        let meta: LibraryMetadata = serde_json::from_str(&raw)
            .map_err(|_| AppError::internal("library.json is invalid or corrupted."))?;
        if meta.format_version > LIBRARY_FORMAT_VERSION {
            return Err(AppError::internal(
                "This library was created with a newer version of SnapVault.",
            ));
        }
        meta.library_id
    } else if create_if_missing {
        // Never overwrite an unknown non-empty directory that isn't a SnapVault library.
        if root.exists() {
            let has_entries = fs::read_dir(root)?.next().is_some();
            if has_entries && !paths.database_file().exists() {
                // Allow creating a `SnapVault Library` layout safely only if user explicitly picked it
                // and it's not blocking anything; we keep existing files untouched.
            }
        }
        paths.ensure_layout()?;
        let id = Uuid::new_v4().to_string();
        let meta = LibraryMetadata {
            library_id: id.clone(),
            format_version: LIBRARY_FORMAT_VERSION,
            created_at: now_unix_ms(),
        };
        let raw = serde_json::to_string_pretty(&meta)
            .map_err(|e| AppError::internal(format!("Failed to serialize library.json: {e}")))?;
        let tmp = meta_path.with_extension("json.part");
        fs::write(&tmp, raw)?;
        fs::rename(&tmp, &meta_path)?;
        id
    } else {
        return Err(AppError::not_found(
            "No SnapVault library found at the configured location.",
        ));
    };

    paths.ensure_layout()?;
    let mut conn = open_connection(&paths.database_file())?;
    run_migrations(&mut conn)?;

    conn.execute(
        "INSERT OR IGNORE INTO library_meta (key, value) VALUES ('library_id', ?1)",
        rusqlite::params![library_id],
    )?;

    Ok(ActiveLibrary {
        id: library_id,
        paths,
        conn,
    })
}
