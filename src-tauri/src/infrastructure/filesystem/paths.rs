//! Managed library path resolution and root confinement checks.
//!
//! All content-addressed blob and thumbnail paths are derived from validated
//! 64-character lowercase SHA-256 hex strings — never from untrusted user input.

use std::path::{Path, PathBuf};

use directories::ProjectDirs;

use crate::contracts::{AppError, AppResult};

pub fn app_config_dir() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "snapvault", "SnapVault")
        .ok_or_else(|| AppError::internal("Could not resolve OS application config directory."))?;
    let path = dirs.config_dir().to_path_buf();
    std::fs::create_dir_all(&path)?;
    Ok(path)
}

pub fn bootstrap_file_path() -> AppResult<PathBuf> {
    Ok(app_config_dir()?.join("bootstrap.json"))
}

#[derive(Debug, Clone)]
pub struct LibraryPaths {
    pub root: PathBuf,
}

impl LibraryPaths {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn metadata_file(&self) -> PathBuf {
        self.root.join("library.json")
    }

    pub fn database_dir(&self) -> PathBuf {
        self.root.join("database")
    }

    pub fn database_file(&self) -> PathBuf {
        self.database_dir().join("library.sqlite")
    }

    pub fn blobs_dir(&self) -> PathBuf {
        self.root.join("blobs")
    }

    pub fn thumbnails_dir(&self) -> PathBuf {
        self.root.join("thumbnails").join("v1")
    }

    pub fn staging_dir(&self) -> PathBuf {
        self.root.join("staging")
    }

    pub fn ensure_layout(&self) -> AppResult<()> {
        std::fs::create_dir_all(&self.root)?;
        std::fs::create_dir_all(self.database_dir())?;
        std::fs::create_dir_all(self.blobs_dir())?;
        std::fs::create_dir_all(self.thumbnails_dir())?;
        std::fs::create_dir_all(self.staging_dir())?;
        Ok(())
    }

    pub fn blob_relative_path(hash: &str) -> AppResult<String> {
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(AppError::invalid_input("Invalid SHA-256 blob hash."));
        }
        let lower = hash.to_ascii_lowercase();
        Ok(format!("{}/{}/{}", &lower[0..2], &lower[2..4], lower))
    }

    pub fn blob_abs_path(&self, hash: &str) -> AppResult<PathBuf> {
        let rel = Self::blob_relative_path(hash)?;
        Ok(self.blobs_dir().join(rel))
    }

    pub fn thumbnail_abs_path(&self, hash: &str, size: u32) -> AppResult<PathBuf> {
        if hash.len() != 64 || !hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(AppError::invalid_input("Invalid SHA-256 blob hash."));
        }
        let lower = hash.to_ascii_lowercase();
        Ok(self
            .thumbnails_dir()
            .join(&lower[0..2])
            .join(format!("{lower}_{size}.webp")))
    }

    pub fn is_inside_root(&self, candidate: &Path) -> bool {
        let Ok(root_canon) = self.root.canonicalize() else {
            return false;
        };
        let Ok(cand_canon) = candidate.canonicalize() else {
            return false;
        };
        cand_canon.starts_with(root_canon)
    }
}
