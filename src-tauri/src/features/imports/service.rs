use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::contracts::{AppError, AppResult};
use crate::infrastructure::database::now_unix_ms;
use crate::infrastructure::filesystem::{cleanup_staging, commit_blob, stage_and_hash, LibraryPaths};
use crate::infrastructure::imaging::{generate_thumbnail, inspect_image};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportItemOutcome {
    pub source_path: String,
    pub outcome: String, // "accepted" | "duplicate" | "skipped" | "failed"
    pub screenshot_id: Option<String>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportBatchResult {
    pub batch_id: String,
    pub discovered: usize,
    pub accepted: usize,
    pub duplicates: usize,
    pub skipped: usize,
    pub failed: usize,
    pub outcomes: Vec<ImportItemOutcome>,
}

const THUMB_SIZE_PX: u32 = 512;

pub fn collect_image_paths(inputs: &[String]) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for raw in inputs {
        let p = PathBuf::from(raw);
        if p.is_file() {
            out.push(p);
        } else if p.is_dir() {
            walk_dir_shallow_or_recursive(&p, 0, &mut out);
        }
    }
    out
}

fn walk_dir_shallow_or_recursive(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > 6 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                let lower = ext.to_ascii_lowercase();
                if matches!(lower.as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp") {
                    out.push(path);
                }
            }
        } else if path.is_dir() {
            walk_dir_shallow_or_recursive(&path, depth + 1, out);
        }
    }
}

pub fn import_files(
    conn: &mut Connection,
    paths: &LibraryPaths,
    inputs: &[String],
    source_kind: &str,
) -> AppResult<ImportBatchResult> {
    let batch_id = Uuid::new_v4().to_string();
    let request_id = Uuid::new_v4().to_string();
    let now = now_unix_ms();

    let candidates = collect_image_paths(inputs);
    let discovered = candidates.len();

    conn.execute(
        "INSERT INTO import_batches (id, request_id, source_kind, state, discovered_count, created_at)
         VALUES (?1, ?2, ?3, 'running', ?4, ?5)",
        params![batch_id, request_id, source_kind, discovered as i64, now],
    )?;

    let mut accepted = 0usize;
    let mut duplicates = 0usize;
    let mut skipped = 0usize;
    let mut failed = 0usize;
    let mut outcomes = Vec::with_capacity(discovered);

    for src in candidates {
        let src_str = src.to_string_lossy().to_string();

        // Never import files already inside the managed library root
        if paths.is_inside_root(&src) {
            skipped += 1;
            let _ = record_source(conn, &batch_id, None, &src_str, "skipped", Some("PATH_NOT_ALLOWED"), now);
            outcomes.push(ImportItemOutcome {
                source_path: src_str,
                outcome: "skipped".to_string(),
                screenshot_id: None,
                error_message: Some("Skipped file inside the managed library folder.".to_string()),
            });
            continue;
        }

        let res = import_single_file(conn, paths, &batch_id, &src, now);
        match res {
            Ok((screenshot_id, is_dup)) => {
                if is_dup {
                    duplicates += 1;
                    outcomes.push(ImportItemOutcome {
                        source_path: src_str,
                        outcome: "duplicate".to_string(),
                        screenshot_id: Some(screenshot_id),
                        error_message: None,
                    });
                } else {
                    accepted += 1;
                    outcomes.push(ImportItemOutcome {
                        source_path: src_str,
                        outcome: "accepted".to_string(),
                        screenshot_id: Some(screenshot_id),
                        error_message: None,
                    });
                }
            }
            Err(err) => {
                failed += 1;
                let code = format!("{:?}", err.code);
                let _ = record_source(conn, &batch_id, None, &src_str, "failed", Some(&code), now);
                outcomes.push(ImportItemOutcome {
                    source_path: src_str,
                    outcome: "failed".to_string(),
                    screenshot_id: None,
                    error_message: Some(err.safe_message),
                });
            }
        }
    }

    let done_at = now_unix_ms();
    conn.execute(
        "UPDATE import_batches
         SET state = 'completed',
             accepted_count = ?1,
             duplicate_count = ?2,
             skipped_count = ?3,
             failed_count = ?4,
             completed_at = ?5
         WHERE id = ?6",
        params![
            accepted as i64,
            duplicates as i64,
            skipped as i64,
            failed as i64,
            done_at,
            batch_id
        ],
    )?;

    Ok(ImportBatchResult {
        batch_id,
        discovered,
        accepted,
        duplicates,
        skipped,
        failed,
        outcomes,
    })
}

fn import_single_file(
    conn: &mut Connection,
    paths: &LibraryPaths,
    batch_id: &str,
    source: &Path,
    now: i64,
) -> AppResult<(String, bool)> {
    // 1. Inspect actual image content & enforce pixel limits before staging
    let info = inspect_image(source)?;

    // 2. Stage copy + compute full SHA-256 without touching the original
    let staged = stage_and_hash(paths, source)?;

    // 3. Promote to immutable content-addressed blob location
    if let Err(err) = commit_blob(paths, &staged) {
        cleanup_staging(&staged);
        return Err(err);
    }

    // 4. Generate rebuildable thumbnail best-effort (never fail import on thumb failure)
    if let (Ok(blob_abs), Ok(thumb_abs)) = (
        paths.blob_abs_path(&staged.hash),
        paths.thumbnail_abs_path(&staged.hash, THUMB_SIZE_PX),
    ) {
        let _ = generate_thumbnail(&blob_abs, &thumb_abs, THUMB_SIZE_PX);
    }

    let filename = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("screenshot")
        .to_string();
    let src_str = source.to_string_lossy().to_string();
    let screenshot_id = Uuid::new_v4().to_string();

    // 5. Commit blob, logical screenshot, initial OCR status, category, and provenance atomically
    let tx = conn.transaction()?;

    let existing_live_count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE blob_hash = ?1 AND deleted_at IS NULL",
        params![staged.hash],
        |r| r.get(0),
    )?;
    let is_duplicate = existing_live_count > 0;

    tx.execute(
        "INSERT OR IGNORE INTO blobs (hash, relative_path, size_bytes, state, created_at)
         VALUES (?1, ?2, ?3, 'ready', ?4)",
        params![staged.hash, staged.relative_path, staged.size_bytes as i64, now],
    )?;

    tx.execute(
        "INSERT INTO screenshots (id, blob_hash, filename, format, width, height, imported_at, favorite, note, updated_at, revision)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, '', ?7, 1)",
        params![
            screenshot_id,
            staged.hash,
            filename,
            info.format,
            info.width as i64,
            info.height as i64,
            now
        ],
    )?;

    // Rule-based initial category hint from filename
    let (cat_id, reason) = infer_category_from_filename(&filename);
    tx.execute(
        "INSERT OR IGNORE INTO screenshot_categories (screenshot_id, category_id, assignment_type, reason_code, rule_version, assigned_at)
         VALUES (?1, ?2, 'auto', ?3, 1, ?4)",
        params![screenshot_id, cat_id, reason, now],
    )?;

    // Mark OCR as unavailable if Tesseract isn't wired yet, or queued otherwise
    tx.execute(
        "INSERT INTO ocr_results (screenshot_id, language, status) VALUES (?1, 'eng', 'unavailable')",
        params![screenshot_id],
    )?;

    let outcome = if is_duplicate { "duplicate" } else { "accepted" };
    record_source(&tx, batch_id, Some(&screenshot_id), &src_str, outcome, None, now)?;

    tx.commit()?;

    // 6. Record durable stage jobs and run best-effort local QR decode & FTS5 sync
    let job_qr = crate::features::jobs::enqueue_job(
        conn,
        Some(&screenshot_id),
        "decode_qr",
        &format!("qr:{screenshot_id}:v1"),
        50,
    )?;
    if let Ok(blob_abs) = paths.blob_abs_path(&staged.hash) {
        match crate::features::qr::decode_and_store_qr(conn, &screenshot_id, &blob_abs) {
            Ok(_) => {
                let _ = crate::features::jobs::mark_job_state(conn, &job_qr, "succeeded", None);
            }
            Err(_) => {
                let _ = crate::features::jobs::mark_job_state(
                    conn,
                    &job_qr,
                    "failed",
                    Some("QR_DECODE_FAILED"),
                );
            }
        }
        if crate::features::ocr::is_tesseract_available() {
            let job_ocr = crate::features::jobs::enqueue_job(
                conn,
                Some(&screenshot_id),
                "recognize_text",
                &format!("ocr:{screenshot_id}:eng:v1"),
                60,
            )?;
            match crate::features::ocr::run_local_ocr(conn, &screenshot_id, &blob_abs, "eng") {
                Ok(_) => {
                    let _ =
                        crate::features::jobs::mark_job_state(conn, &job_ocr, "succeeded", None);
                }
                Err(_) => {
                    let _ = crate::features::jobs::mark_job_state(
                        conn,
                        &job_ocr,
                        "failed",
                        Some("OCR_FAILED"),
                    );
                }
            }
        }
    }
    let _ = crate::features::search::sync_screenshot_index(conn, &screenshot_id);

    Ok((screenshot_id, is_duplicate))
}

fn record_source(
    conn: &Connection,
    batch_id: &str,
    screenshot_id: Option<&str>,
    source_path: &str,
    outcome: &str,
    error_code: Option<&str>,
    now: i64,
) -> AppResult<()> {
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO import_sources (id, batch_id, screenshot_id, source_path, outcome, error_code, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![id, batch_id, screenshot_id, source_path, outcome, error_code, now],
    )
    .map_err(AppError::from)?;
    Ok(())
}

fn infer_category_from_filename(filename: &str) -> (&'static str, &'static str) {
    let lower = filename.to_ascii_lowercase();
    if lower.contains("receipt") || lower.contains("invoice") || lower.contains("order") {
        ("cat-receipts", "filename_keyword")
    } else if lower.contains("error") || lower.contains("crash") || lower.contains("exception") || lower.contains("bug") {
        ("cat-errors", "filename_keyword")
    } else if lower.contains("code") || lower.contains("terminal") || lower.contains("console") {
        ("cat-development", "filename_keyword")
    } else if lower.contains("qr") {
        ("cat-qr", "filename_keyword")
    } else if lower.contains("chart") || lower.contains("metric") || lower.contains("dashboard") || lower.contains("graph") {
        ("cat-charts", "filename_keyword")
    } else if lower.contains("map") {
        ("cat-maps", "filename_keyword")
    } else if lower.contains("design") || lower.contains("wireframe") || lower.contains("figma") {
        ("cat-design", "filename_keyword")
    } else if lower.contains("chat") || lower.contains("slack") || lower.contains("message") {
        ("cat-conversations", "filename_keyword")
    } else {
        ("cat-uncategorized", "default")
    }
}
