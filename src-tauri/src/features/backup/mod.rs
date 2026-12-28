//! Consistent, WAL-safe snapshot backups and staged restores.
//!
//! Backups use SQLite `VACUUM INTO` and record SHA-256 checksums for the database
//! snapshot and every managed blob inside `manifest.json`. Restores always validate
//! all checksums and require an empty destination directory so the active library
//! can never be overwritten or corrupted.

use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::app::bootstrap::open_library;
use crate::contracts::{AppError, AppResult, ErrorCode};
use crate::infrastructure::database::{now_unix_ms, CURRENT_SCHEMA_VERSION};
use crate::infrastructure::filesystem::LibraryPaths;

pub const BACKUP_FORMAT_VERSION: i64 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifest {
    pub format_version: i64,
    pub library_id: String,
    pub schema_version: i64,
    pub created_at: i64,
    pub screenshot_count: i64,
    pub blob_count: usize,
    pub total_bytes: u64,
    pub entries: Vec<BackupEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResultDto {
    pub backup_path: String,
    pub screenshot_count: i64,
    pub blob_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupValidationDto {
    pub valid: bool,
    pub backup_path: String,
    pub library_id: String,
    pub schema_version: i64,
    pub created_at: i64,
    pub screenshot_count: i64,
    pub blob_count: usize,
    pub total_bytes: u64,
}

fn hash_file_sha256(path: &Path) -> AppResult<(String, u64)> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        total = total.saturating_add(n as u64);
        hasher.update(&buf[..n]);
    }
    Ok((hex::encode(hasher.finalize()), total))
}

fn is_safe_relative(rel: &str) -> bool {
    let p = Path::new(rel);
    !p.is_absolute()
        && p.components().all(|c| matches!(c, std::path::Component::Normal(_)))
}

/// Creates a verified, consistent snapshot backup outside the active library root.
/// Uses SQLite `VACUUM INTO` so WAL state is captured atomically and safely.
pub fn create_backup(
    conn: &Connection,
    lib_id: &str,
    lib_paths: &LibraryPaths,
    dest_parent: &Path,
) -> AppResult<BackupResultDto> {
    if !dest_parent.is_dir() {
        return Err(AppError::invalid_input("Backup destination folder does not exist."));
    }
    if lib_paths.is_inside_root(dest_parent) {
        return Err(AppError::path_not_allowed(
            "Backup destination cannot be inside the active SnapVault library.",
        ));
    }

    let now = now_unix_ms();
    let short_id = &Uuid::new_v4().to_string()[..8];
    let backup_dir = dest_parent.join(format!("snapvault-backup-{now}-{short_id}"));
    let staging_dir = dest_parent.join(format!(".snapvault-backup-{short_id}.part"));

    fs::create_dir_all(staging_dir.join("database"))?;
    fs::create_dir_all(staging_dir.join("blobs"))?;

    let snapshot_res = (|| -> AppResult<BackupResultDto> {
        // 1. Consistent SQLite snapshot via VACUUM INTO
        let db_dest = staging_dir.join("database").join("library.sqlite");
        let db_dest_str = db_dest.to_string_lossy().replace('\'', "''");
        conn.execute(&format!("VACUUM INTO '{db_dest_str}'"), [])
            .map_err(|e| AppError::internal(format!("Failed to snapshot SQLite database: {e}")))?;

        let mut entries = Vec::new();
        let mut total_bytes = 0u64;

        let (db_hash, db_size) = hash_file_sha256(&db_dest)?;
        total_bytes = total_bytes.saturating_add(db_size);
        entries.push(BackupEntry {
            relative_path: "database/library.sqlite".to_string(),
            size_bytes: db_size,
            sha256: db_hash,
        });

        // 2. Copy all referenced ready blobs
        let screenshot_count: i64 =
            conn.query_row("SELECT COUNT(*) FROM screenshots", [], |r| r.get(0))?;
        let blob_hashes: Vec<String> = {
            let mut stmt = conn.prepare("SELECT hash FROM blobs WHERE state = 'ready'")?;
            let rows = stmt
                .query_map([], |r| r.get(0))?
                .collect::<Result<Vec<_>, _>>()?;
            rows
        };

        for hash in &blob_hashes {
            let rel = LibraryPaths::blob_relative_path(hash)?;
            let src = lib_paths.blob_abs_path(hash)?;
            if !src.exists() {
                return Err(AppError::not_found(format!(
                    "Managed blob {hash} is missing and cannot be backed up."
                )));
            }
            let dst = staging_dir.join("blobs").join(&rel);
            if let Some(parent) = dst.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::copy(&src, &dst)?;
            let (copied_hash, copied_size) = hash_file_sha256(&dst)?;
            if copied_hash != *hash {
                return Err(AppError::internal("Backup blob checksum verification failed."));
            }
            total_bytes = total_bytes.saturating_add(copied_size);
            entries.push(BackupEntry {
                relative_path: format!("blobs/{rel}"),
                size_bytes: copied_size,
                sha256: copied_hash,
            });
        }

        // 3. Write manifest.json
        let manifest = BackupManifest {
            format_version: BACKUP_FORMAT_VERSION,
            library_id: lib_id.to_string(),
            schema_version: CURRENT_SCHEMA_VERSION,
            created_at: now,
            screenshot_count,
            blob_count: blob_hashes.len(),
            total_bytes,
            entries,
        };
        let manifest_json = serde_json::to_string_pretty(&manifest)
            .map_err(|e| AppError::internal(format!("Failed to serialize backup manifest: {e}")))?;
        fs::write(staging_dir.join("manifest.json"), manifest_json)?;

        // 4. Promote staging dir to final backup dir
        fs::rename(&staging_dir, &backup_dir)?;

        Ok(BackupResultDto {
            backup_path: backup_dir.to_string_lossy().to_string(),
            screenshot_count,
            blob_count: blob_hashes.len(),
            total_bytes,
        })
    })();

    if snapshot_res.is_err() {
        let _ = fs::remove_dir_all(&staging_dir);
    }

    snapshot_res
}

/// Validates a backup directory's manifest, schema version, and every entry SHA-256.
pub fn validate_backup(backup_dir: &Path) -> AppResult<(BackupManifest, BackupValidationDto)> {
    let manifest_path = backup_dir.join("manifest.json");
    if !manifest_path.exists() {
        return Err(AppError::new(
            ErrorCode::BackupInvalid,
            "Selected folder does not contain a SnapVault backup manifest.json.",
            false,
        ));
    }

    let raw = fs::read_to_string(&manifest_path)?;
    let manifest: BackupManifest = serde_json::from_str(&raw).map_err(|_| {
        AppError::new(ErrorCode::BackupInvalid, "Backup manifest.json is invalid.", false)
    })?;

    if manifest.format_version > BACKUP_FORMAT_VERSION {
        return Err(AppError::new(
            ErrorCode::BackupInvalid,
            "Backup format version is newer than this version of SnapVault.",
            false,
        ));
    }
    if manifest.schema_version > CURRENT_SCHEMA_VERSION {
        return Err(AppError::new(
            ErrorCode::BackupInvalid,
            "Backup database schema is newer than this version of SnapVault.",
            false,
        ));
    }

    for entry in &manifest.entries {
        if !is_safe_relative(&entry.relative_path) {
            return Err(AppError::new(
                ErrorCode::BackupInvalid,
                "Backup manifest contains an unsafe relative path.",
                false,
            ));
        }
        let target = backup_dir.join(&entry.relative_path);
        if !target.is_file() {
            return Err(AppError::new(
                ErrorCode::BackupInvalid,
                format!("Backup is missing required file: {}", entry.relative_path),
                false,
            ));
        }
        let (actual_hash, actual_size) = hash_file_sha256(&target)?;
        if actual_size != entry.size_bytes || actual_hash != entry.sha256 {
            return Err(AppError::new(
                ErrorCode::BackupInvalid,
                format!("Checksum mismatch detected in backup file: {}", entry.relative_path),
                false,
            ));
        }
    }

    let dto = BackupValidationDto {
        valid: true,
        backup_path: backup_dir.to_string_lossy().to_string(),
        library_id: manifest.library_id.clone(),
        schema_version: manifest.schema_version,
        created_at: manifest.created_at,
        screenshot_count: manifest.screenshot_count,
        blob_count: manifest.blob_count,
        total_bytes: manifest.total_bytes,
    };

    Ok((manifest, dto))
}

/// Restores a validated backup into a fresh target directory (never overwriting
/// an active library), verifies hashes, opens & migrates the restored library.
pub fn restore_backup_to_dir(backup_dir: &Path, target_dir: &Path) -> AppResult<PathBuf> {
    let (manifest, _) = validate_backup(backup_dir)?;

    if target_dir.exists() && fs::read_dir(target_dir)?.next().is_some() {
        return Err(AppError::invalid_input(
            "Restore target folder must be empty so existing data is never overwritten.",
        ));
    }

    fs::create_dir_all(target_dir)?;

    for entry in &manifest.entries {
        let src = backup_dir.join(&entry.relative_path);
        let dst = target_dir.join(&entry.relative_path);
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(&src, &dst)?;
        let (actual_hash, actual_size) = hash_file_sha256(&dst)?;
        if actual_size != entry.size_bytes || actual_hash != entry.sha256 {
            let _ = fs::remove_dir_all(target_dir);
            return Err(AppError::new(
                ErrorCode::BackupInvalid,
                "Restored file failed integrity verification.",
                false,
            ));
        }
    }

    // Write library.json so open_library recognizes the restored root
    let meta = crate::app::state::LibraryMetadata {
        library_id: manifest.library_id,
        format_version: 1,
        created_at: manifest.created_at,
    };
    let meta_json = serde_json::to_string_pretty(&meta)
        .map_err(|e| AppError::internal(format!("Failed to write library.json: {e}")))?;
    fs::write(target_dir.join("library.json"), meta_json)?;

    // Open & verify database integrity/migrations before returning
    let _ = open_library(target_dir, false)?;

    Ok(target_dir.to_path_buf())
}
