//! Content-addressed immutable blob staging and atomic commit.
//!
//! Streams bytes into a temporary `.part` file inside `staging/` while computing
//! SHA-256 and enforcing the 100 MB cap, then promotes atomically into `blobs/`.
//! Existing identical blobs are reused without overwriting or touching source files.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::Path;

use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::contracts::{AppError, AppResult};
use crate::infrastructure::filesystem::LibraryPaths;

pub const MAX_IMAGE_BYTES: u64 = 100 * 1024 * 1024; // 100 MB provisional limit

#[derive(Debug, Clone)]
pub struct StagedBlob {
    pub hash: String,
    pub relative_path: String,
    pub size_bytes: u64,
    pub staging_path: std::path::PathBuf,
}

/// Copies `source` into the library's staging directory while streaming SHA-256
/// and enforcing byte limits. Never modifies or removes `source`.
pub fn stage_and_hash(paths: &LibraryPaths, source: &Path) -> AppResult<StagedBlob> {
    let meta = fs::metadata(source)?;
    if !meta.is_file() {
        return Err(AppError::unsupported_image("Selected path is not a regular file."));
    }
    if meta.len() == 0 {
        return Err(AppError::unsupported_image("Image file is empty."));
    }
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(AppError::unsupported_image("Image exceeds the 100 MB size limit."));
    }

    fs::create_dir_all(paths.staging_dir())?;
    let staging_path = paths.staging_dir().join(format!("{}.part", Uuid::new_v4()));

    let mut src_file = File::open(source)?;
    let mut dst_file = File::create(&staging_path)?;

    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    let mut total: u64 = 0;

    let copy_res = (|| -> AppResult<()> {
        loop {
            let n = src_file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            total = total.saturating_add(n as u64);
            if total > MAX_IMAGE_BYTES {
                return Err(AppError::unsupported_image("Image exceeds the 100 MB size limit."));
            }
            hasher.update(&buffer[..n]);
            dst_file.write_all(&buffer[..n])?;
        }
        dst_file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = copy_res {
        let _ = fs::remove_file(&staging_path);
        return Err(err);
    }

    let hash = hex::encode(hasher.finalize());
    let relative_path = LibraryPaths::blob_relative_path(&hash)?;

    Ok(StagedBlob {
        hash,
        relative_path,
        size_bytes: total,
        staging_path,
    })
}

/// Promotes a staged blob into its content-addressed immutable location.
/// If a valid blob with the same SHA-256 already exists, removes the staging copy.
pub fn commit_blob(paths: &LibraryPaths, staged: &StagedBlob) -> AppResult<()> {
    let dest = paths.blob_abs_path(&staged.hash)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }

    if dest.exists() {
        let _ = fs::remove_file(&staged.staging_path);
        return Ok(());
    }

    fs::rename(&staged.staging_path, &dest)?;
    Ok(())
}

pub fn cleanup_staging(staged: &StagedBlob) {
    let _ = fs::remove_file(&staged.staging_path);
}
