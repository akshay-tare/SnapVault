//! Structured error types serialized across the Tauri IPC boundary.
//! Every error includes a correlation ID so support diagnostics stay privacy-safe.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidInput,
    PathNotAllowed,
    NotFound,
    Conflict,
    UnsupportedImage,
    DecodeFailed,
    DiskFull,
    LibraryBusy,
    LibraryNotInitialized,
    OcrEngineUnavailable,
    BackupInvalid,
    InternalError,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: ErrorCode,
    pub safe_message: String,
    pub retryable: bool,
    pub correlation_id: String,
}

impl AppError {
    pub fn new(code: ErrorCode, safe_message: impl Into<String>, retryable: bool) -> Self {
        Self {
            code,
            safe_message: safe_message.into(),
            retryable,
            correlation_id: Uuid::new_v4().to_string(),
        }
    }

    pub fn invalid_input(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidInput, msg, false)
    }

    pub fn not_found(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, msg, false)
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::InternalError, msg, false)
    }

    pub fn path_not_allowed(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::PathNotAllowed, msg, false)
    }

    pub fn library_not_initialized() -> Self {
        Self::new(
            ErrorCode::LibraryNotInitialized,
            "No library is currently initialized. Choose a library folder to continue.",
            false,
        )
    }

    pub fn conflict(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::Conflict, msg, true)
    }

    pub fn unsupported_image(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::UnsupportedImage, msg, false)
    }

    pub fn decode_failed(msg: impl Into<String>) -> Self {
        Self::new(ErrorCode::DecodeFailed, msg, false)
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?}: {}", self.code, self.safe_message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        match err {
            rusqlite::Error::QueryReturnedNoRows => Self::not_found("Requested record was not found."),
            rusqlite::Error::SqliteFailure(sqlite_err, _)
                if sqlite_err.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE =>
            {
                Self::conflict("A record with that value already exists.")
            }
            _ => Self::internal(format!("Database operation failed: {err}")),
        }
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        Self::new(
            ErrorCode::InternalError,
            format!("File operation failed: {}", err.kind()),
            matches!(err.kind(), std::io::ErrorKind::Interrupted | std::io::ErrorKind::WouldBlock),
        )
    }
}

pub type AppResult<T> = Result<T, AppError>;
