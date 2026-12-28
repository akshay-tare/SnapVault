//! Non-blocking background batch OCR worker.
//!
//! Executes local Tesseract subprocesses completely outside the SQLite `AppState`
//! mutex so browsing, searching, and pagination remain responsive during large scans.
//! Controlled by atomic flags (`BATCH_RUNNING`, `BATCH_CANCEL`) for safe cancellation.

use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::params;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::app::state::AppState;
use crate::contracts::{AppError, AppResult, ErrorCode};
use crate::features::ocr::resolve_tesseract_command;
use crate::features::search::sync_screenshot_index;
use crate::infrastructure::database::now_unix_ms;

static BATCH_RUNNING: AtomicBool = AtomicBool::new(false);
static BATCH_CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrProgressPayload {
    pub active: bool,
    pub processed: usize,
    pub total: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub current_file: String,
    pub cancelled: bool,
}

pub fn cancel_batch_ocr() {
    BATCH_CANCEL.store(true, Ordering::SeqCst);
}

pub fn start_batch_ocr(app: AppHandle, state: &AppState) -> AppResult<usize> {
    let Some(tesseract_bin) = resolve_tesseract_command() else {
        return Err(AppError::new(
            ErrorCode::OcrEngineUnavailable,
            "Tesseract OCR is not installed or bundled.",
            false,
        ));
    };

    if BATCH_RUNNING
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err(AppError::conflict("Batch OCR is already running."));
    }

    BATCH_CANCEL.store(false, Ordering::SeqCst);

    // Collect pending screenshots (id, filename, blob_path) under a short lock
    let pending: Vec<(String, String, PathBuf)> = {
        let guard = state
            .active
            .lock()
            .map_err(|_| {
                BATCH_RUNNING.store(false, Ordering::SeqCst);
                AppError::internal("Application state lock was poisoned.")
            })?;
        let Some(lib) = guard.as_ref() else {
            BATCH_RUNNING.store(false, Ordering::SeqCst);
            return Err(AppError::library_not_initialized());
        };

        let mut stmt = lib.conn.prepare(
            "SELECT s.id, s.filename, s.blob_hash
             FROM screenshots s
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             WHERE s.deleted_at IS NULL
               AND COALESCE(o.status, 'unavailable') NOT IN ('completed', 'no_text')
             ORDER BY s.imported_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;

        let mut list = Vec::with_capacity(rows.len());
        for (id, filename, hash) in rows {
            if let Ok(abs) = lib.paths.blob_abs_path(&hash) {
                if abs.exists() {
                    list.push((id, filename, abs));
                }
            }
        }
        list
    };

    let total = pending.len();
    if total == 0 {
        BATCH_RUNNING.store(false, Ordering::SeqCst);
        let _ = app.emit(
            "ocr:progress",
            OcrProgressPayload {
                active: false,
                processed: 0,
                total: 0,
                succeeded: 0,
                failed: 0,
                current_file: String::new(),
                cancelled: false,
            },
        );
        return Ok(0);
    }

    let _ = app.emit(
        "ocr:progress",
        OcrProgressPayload {
            active: true,
            processed: 0,
            total,
            succeeded: 0,
            failed: 0,
            current_file: pending[0].1.clone(),
            cancelled: false,
        },
    );

    std::thread::spawn(move || {
        let mut processed = 0usize;
        let mut succeeded = 0usize;
        let mut failed = 0usize;
        let mut was_cancelled = false;

        for (id, filename, blob_path) in pending {
            if BATCH_CANCEL.load(Ordering::SeqCst) {
                was_cancelled = true;
                break;
            }

            let _ = app.emit(
                "ocr:progress",
                OcrProgressPayload {
                    active: true,
                    processed,
                    total,
                    succeeded,
                    failed,
                    current_file: filename.clone(),
                    cancelled: false,
                },
            );

            // Run Tesseract completely OUTSIDE the SQLite lock so UI never freezes
            let output = Command::new(&tesseract_bin)
                .arg(&blob_path)
                .arg("stdout")
                .arg("-l")
                .arg("eng")
                .output();

            let now = now_unix_ms();
            let result_ok = match &output {
                Ok(out) if out.status.success() => {
                    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                    Some(text)
                }
                _ => None,
            };

            if let Some(app_state) = app.try_state::<AppState>() {
                if let Ok(guard) = app_state.active.lock() {
                    if let Some(lib) = guard.as_ref() {
                        match result_ok {
                            Some(text) => {
                                let status = if text.is_empty() { "no_text" } else { "completed" };
                                let _ = lib.conn.execute(
                                    "INSERT INTO ocr_results (screenshot_id, language, engine_version, pipeline_version, status, raw_text, completed_at, error_code)
                                     VALUES (?1, 'eng', 'tesseract-cli', 1, ?2, ?3, ?4, NULL)
                                     ON CONFLICT(screenshot_id) DO UPDATE SET
                                       engine_version = excluded.engine_version,
                                       status = excluded.status,
                                       raw_text = excluded.raw_text,
                                       completed_at = excluded.completed_at,
                                       error_code = NULL",
                                    params![id, status, text, now],
                                );
                                let _ = sync_screenshot_index(&lib.conn, &id);
                                succeeded += 1;
                            }
                            None => {
                                let _ = lib.conn.execute(
                                    "INSERT INTO ocr_results (screenshot_id, language, status, completed_at, error_code)
                                     VALUES (?1, 'eng', 'failed', ?2, 'OCR_FAILED')
                                     ON CONFLICT(screenshot_id) DO UPDATE SET
                                       status = 'failed',
                                       error_code = 'OCR_FAILED',
                                       completed_at = excluded.completed_at",
                                    params![id, now],
                                );
                                failed += 1;
                            }
                        }
                    }
                }
            }

            processed += 1;

            if processed % 3 == 0 || processed == total {
                if let Some(app_state) = app.try_state::<AppState>() {
                    if let Ok(guard) = app_state.active.lock() {
                        if let Some(lib) = guard.as_ref() {
                            let _ = app.emit("library:changed", &lib.id);
                        }
                    }
                }
            }
        }

        // Re-run rule-based auto-categorization using newly extracted text (preserves manual overrides)
        if let Some(app_state) = app.try_state::<AppState>() {
            if let Ok(guard) = app_state.active.lock() {
                if let Some(lib) = guard.as_ref() {
                    let _ = crate::features::organization::classifier::auto_categorize_all(&lib.conn);
                    let _ = app.emit("library:changed", &lib.id);
                }
            }
        }

        BATCH_RUNNING.store(false, Ordering::SeqCst);
        let _ = app.emit(
            "ocr:progress",
            OcrProgressPayload {
                active: false,
                processed,
                total,
                succeeded,
                failed,
                current_file: String::new(),
                cancelled: was_cancelled,
            },
        );
    });

    Ok(total)
}
