use std::path::Path;
use std::process::Command;

use rusqlite::{params, Connection};

use crate::contracts::{AppError, AppResult};
use crate::features::search::sync_screenshot_index;
use crate::infrastructure::database::now_unix_ms;

/// Returns true if a local `tesseract` binary is available on PATH.
pub fn is_tesseract_available() -> bool {
    Command::new("tesseract")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// Runs local offline Tesseract OCR on an image file and stores the result.
/// Never sends image bytes over the network.
pub fn run_local_ocr(
    conn: &Connection,
    screenshot_id: &str,
    image_path: &Path,
    language: &str,
) -> AppResult<String> {
    if !is_tesseract_available() {
        conn.execute(
            "INSERT INTO ocr_results (screenshot_id, language, status, completed_at, error_code)
             VALUES (?1, ?2, 'unavailable', ?3, 'OCR_ENGINE_UNAVAILABLE')
             ON CONFLICT(screenshot_id) DO UPDATE SET
               status = 'unavailable',
               error_code = 'OCR_ENGINE_UNAVAILABLE',
               completed_at = excluded.completed_at",
            params![screenshot_id, language, now_unix_ms()],
        )?;
        return Err(AppError::new(
            crate::contracts::ErrorCode::OcrEngineUnavailable,
            "Tesseract OCR is not installed on this system.",
            false,
        ));
    }

    let output = Command::new("tesseract")
        .arg(image_path)
        .arg("stdout")
        .arg("-l")
        .arg(language)
        .output();

    let now = now_unix_ms();
    match output {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let status = if text.is_empty() { "no_text" } else { "completed" };
            conn.execute(
                "INSERT INTO ocr_results (screenshot_id, language, engine_version, pipeline_version, status, raw_text, completed_at, error_code)
                 VALUES (?1, ?2, 'tesseract-cli', 1, ?3, ?4, ?5, NULL)
                 ON CONFLICT(screenshot_id) DO UPDATE SET
                   language = excluded.language,
                   engine_version = excluded.engine_version,
                   status = excluded.status,
                   raw_text = excluded.raw_text,
                   completed_at = excluded.completed_at,
                   error_code = NULL",
                params![screenshot_id, language, status, text, now],
            )?;
            let _ = sync_screenshot_index(conn, screenshot_id);
            Ok(text)
        }
        _ => {
            conn.execute(
                "INSERT INTO ocr_results (screenshot_id, language, status, completed_at, error_code)
                 VALUES (?1, ?2, 'failed', ?3, 'OCR_FAILED')
                 ON CONFLICT(screenshot_id) DO UPDATE SET
                   status = 'failed',
                   error_code = 'OCR_FAILED',
                   completed_at = excluded.completed_at",
                params![screenshot_id, language, now],
            )?;
            Err(AppError::internal("Local text recognition failed."))
        }
    }
}

pub fn save_text_correction(
    conn: &Connection,
    screenshot_id: &str,
    corrected_text: &str,
) -> AppResult<()> {
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO text_corrections (screenshot_id, corrected_text, revision, updated_at)
         VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(screenshot_id) DO UPDATE SET
           corrected_text = excluded.corrected_text,
           revision = text_corrections.revision + 1,
           updated_at = excluded.updated_at",
        params![screenshot_id, corrected_text, now],
    )?;
    let _ = sync_screenshot_index(conn, screenshot_id);
    Ok(())
}
