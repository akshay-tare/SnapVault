pub mod batch;

use std::path::{Path, PathBuf};
use std::process::Command;

use rusqlite::{params, Connection};

use crate::contracts::{AppError, AppResult};
use crate::features::search::sync_screenshot_index;
use crate::infrastructure::database::now_unix_ms;

/// Resolves a bundled Tesseract executable next to the app binary if present,
/// otherwise falls back to `tesseract` on the system PATH.
pub fn resolve_tesseract_command() -> Option<PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let candidates = [
                dir.join("resources").join("ocr").join("tesseract.exe"),
                dir.join("resources").join("ocr").join("tesseract"),
                dir.join("ocr").join("tesseract.exe"),
            ];
            for candidate in candidates {
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    if Command::new("tesseract")
        .arg("--version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
    {
        return Some(PathBuf::from("tesseract"));
    }

    // Standard Windows install locations fallback (works even if PATH hasn't been refreshed)
    #[cfg(target_os = "windows")]
    {
        let win_candidates = [
            PathBuf::from(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
            PathBuf::from(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
        ];
        for candidate in win_candidates {
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

/// Returns true if a bundled or PATH `tesseract` binary is available locally.
pub fn is_tesseract_available() -> bool {
    resolve_tesseract_command().is_some()
}

/// Helper that builds a `Command` for Tesseract, automatically passing
/// `--tessdata-dir <dir>/tessdata` when running a bundled executable.
pub fn build_tesseract_command(tesseract_bin: &Path, image_path: &Path, language: &str) -> Command {
    let mut cmd = Command::new(tesseract_bin);
    if let Some(parent) = tesseract_bin.parent() {
        let bundled_tessdata = parent.join("tessdata");
        if bundled_tessdata.is_dir() {
            cmd.arg("--tessdata-dir").arg(bundled_tessdata);
        }
    }
    cmd.arg(image_path).arg("stdout").arg("-l").arg(language);
    cmd
}

/// Runs local offline Tesseract OCR on an image file and stores the result.
/// Never sends image bytes over the network.
pub fn run_local_ocr(
    conn: &Connection,
    screenshot_id: &str,
    image_path: &Path,
    language: &str,
) -> AppResult<String> {
    let Some(tesseract_bin) = resolve_tesseract_command() else {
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
            "Tesseract OCR is not installed or bundled.",
            false,
        ));
    };

    let output = build_tesseract_command(&tesseract_bin, image_path, language).output();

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

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedTextItemDto {
    pub screenshot_id: String,
    pub display_name: String,
    pub imported_at: i64,
    pub status: String,
    pub raw_text: String,
    pub corrected_text: Option<String>,
}

pub fn list_extracted_text_items(
    conn: &Connection,
    status_filter: Option<&str>,
) -> AppResult<Vec<ExtractedTextItemDto>> {
    let sql = match status_filter {
        Some("extracted") => {
            "SELECT s.id, s.filename, s.imported_at, COALESCE(o.status, 'unavailable'),
                    COALESCE(o.raw_text, ''), tc.corrected_text
             FROM screenshots s
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
             WHERE s.deleted_at IS NULL
               AND (LENGTH(COALESCE(o.raw_text, '')) > 0 OR LENGTH(COALESCE(tc.corrected_text, '')) > 0)
             ORDER BY s.imported_at DESC LIMIT 200"
        }
        Some("failed") => {
            "SELECT s.id, s.filename, s.imported_at, COALESCE(o.status, 'unavailable'),
                    COALESCE(o.raw_text, ''), tc.corrected_text
             FROM screenshots s
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
             WHERE s.deleted_at IS NULL AND COALESCE(o.status, 'unavailable') IN ('failed', 'unavailable')
             ORDER BY s.imported_at DESC LIMIT 200"
        }
        _ => {
            "SELECT s.id, s.filename, s.imported_at, COALESCE(o.status, 'unavailable'),
                    COALESCE(o.raw_text, ''), tc.corrected_text
             FROM screenshots s
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
             WHERE s.deleted_at IS NULL
             ORDER BY s.imported_at DESC LIMIT 200"
        }
    };

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(ExtractedTextItemDto {
            screenshot_id: r.get(0)?,
            display_name: r.get(1)?,
            imported_at: r.get(2)?,
            status: r.get(3)?,
            raw_text: r.get(4)?,
            corrected_text: r.get(5)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}
