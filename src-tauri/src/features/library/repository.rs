//! Parameterized SQLite queries for screenshots, filtering, FTS5 search, and lifecycle.
//!
//! Guarantees that trashed rows (`deleted_at IS NOT NULL`) are excluded from default
//! library views and search results, and that `purge_items` removes managed blobs only
//! when zero surviving screenshot references remain.

use rusqlite::{params, Connection, OptionalExtension};

use crate::contracts::{AppError, AppResult};
use crate::features::library::dto::{
    CollectionBadge, LibraryCounts, ListFilter, ListScreenshotsResponse, QrCodeDto,
    ScreenshotDetail, ScreenshotSummary, TagBadge,
};
use crate::infrastructure::database::now_unix_ms;

pub fn list_screenshots(conn: &Connection, filter: &ListFilter) -> AppResult<ListScreenshotsResponse> {
    let limit = filter.limit.unwrap_or(100).clamp(1, 200);
    let offset = filter.offset.unwrap_or(0).max(0);

    let mut where_clauses: Vec<String> = Vec::new();
    let mut params_vec: Vec<rusqlite::types::Value> = Vec::new();

    if filter.only_trashed.unwrap_or(false) {
        where_clauses.push("s.deleted_at IS NOT NULL".to_string());
    } else if !filter.include_trashed.unwrap_or(false) {
        where_clauses.push("s.deleted_at IS NULL".to_string());
    }

    if filter.favorites_only.unwrap_or(false) {
        where_clauses.push("s.favorite = 1".to_string());
    }

    if let Some(ref cat_id) = filter.category_id {
        if !cat_id.is_empty() {
            where_clauses.push("sc.category_id = ?".to_string());
            params_vec.push(cat_id.clone().into());
        }
    }

    if let Some(ref tag_id) = filter.tag_id {
        if !tag_id.is_empty() {
            where_clauses.push(
                "EXISTS (SELECT 1 FROM screenshot_tags st WHERE st.screenshot_id = s.id AND st.tag_id = ?)"
                    .to_string(),
            );
            params_vec.push(tag_id.clone().into());
        }
    }

    if let Some(ref col_id) = filter.collection_id {
        if !col_id.is_empty() {
            where_clauses.push(
                "EXISTS (SELECT 1 FROM collection_items ci WHERE ci.screenshot_id = s.id AND ci.collection_id = ?)"
                    .to_string(),
            );
            params_vec.push(col_id.clone().into());
        }
    }

    if let Some(ref fmt) = filter.format {
        if !fmt.is_empty() {
            where_clauses.push("LOWER(s.format) = LOWER(?)".to_string());
            params_vec.push(fmt.clone().into());
        }
    }

    if filter.has_qr.unwrap_or(false) {
        where_clauses.push(
            "EXISTS (SELECT 1 FROM qr_codes q WHERE q.screenshot_id = s.id)".to_string(),
        );
    }

    if filter.has_ocr.unwrap_or(false) {
        where_clauses.push(
            "EXISTS (SELECT 1 FROM ocr_results o WHERE o.screenshot_id = s.id AND o.status = 'completed' AND LENGTH(COALESCE(o.raw_text, '')) > 0)"
                .to_string(),
        );
    }

    if let Some(from_ts) = filter.from_timestamp {
        where_clauses.push("s.imported_at >= ?".to_string());
        params_vec.push(from_ts.into());
    }

    if let Some(to_ts) = filter.to_timestamp {
        where_clauses.push("s.imported_at < ?".to_string());
        params_vec.push(to_ts.into());
    }

    if let Some(ref q) = filter.query {
        let trimmed = q.trim();
        if !trimmed.is_empty() {
            if let Some(fts_query) = crate::features::search::build_safe_fts_query(trimmed) {
                where_clauses.push(
                    "EXISTS (SELECT 1 FROM screenshot_search fts WHERE fts.screenshot_id = s.id AND screenshot_search MATCH ?)"
                        .to_string(),
                );
                params_vec.push(fts_query.into());
            } else {
                let pattern = format!("%{}%", trimmed.to_lowercase());
                where_clauses.push(
                    "(LOWER(s.filename) LIKE ? OR LOWER(s.note) LIKE ?)"
                        .to_string(),
                );
                params_vec.push(pattern.clone().into());
                params_vec.push(pattern.into());
            }
        }
    }

    let where_sql = if where_clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", where_clauses.join(" AND "))
    };

    let order_col = match filter.sort_by.as_deref() {
        Some("name") => "LOWER(s.filename)",
        Some("size") => "b.size_bytes",
        Some("resolution") => "(s.width * s.height)",
        Some("captured") => "COALESCE(s.captured_at, s.imported_at)",
        Some("deleted") => "s.deleted_at",
        _ => "s.imported_at",
    };

    let order_dir = match filter.sort_dir.as_deref() {
        Some("asc") => "ASC",
        _ => "DESC",
    };

    let count_sql = format!(
        "SELECT COUNT(*)
         FROM screenshots s
         JOIN blobs b ON b.hash = s.blob_hash
         LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
         LEFT JOIN categories c ON c.id = sc.category_id
         {where_sql}"
    );

    let total: i64 = conn.query_row(
        &count_sql,
        rusqlite::params_from_iter(params_vec.iter()),
        |row| row.get(0),
    )?;

    let query_sql = format!(
        "SELECT s.id, s.filename, s.blob_hash, s.format, s.width, s.height,
                b.size_bytes, s.imported_at, s.captured_at, s.favorite, s.note,
                sc.category_id, c.name,
                COALESCE(o.status, 'unavailable') AS ocr_status,
                (SELECT COUNT(*) FROM qr_codes q WHERE q.screenshot_id = s.id) AS qr_count,
                s.deleted_at, s.revision
         FROM screenshots s
         JOIN blobs b ON b.hash = s.blob_hash
         LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
         LEFT JOIN categories c ON c.id = sc.category_id
         LEFT JOIN ocr_results o ON o.screenshot_id = s.id
         {where_sql}
         ORDER BY {order_col} {order_dir}, s.id DESC
         LIMIT ? OFFSET ?"
    );

    let mut page_params = params_vec;
    page_params.push(limit.into());
    page_params.push(offset.into());

    let mut stmt = conn.prepare(&query_sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(page_params.iter()), |row| {
        Ok(ScreenshotSummary {
            id: row.get(0)?,
            display_name: row.get(1)?,
            blob_hash: row.get(2)?,
            format: row.get(3)?,
            width: row.get::<_, i64>(4)? as u32,
            height: row.get::<_, i64>(5)? as u32,
            size_bytes: row.get(6)?,
            imported_at: row.get(7)?,
            captured_at: row.get(8)?,
            favorite: row.get::<_, i64>(9)? != 0,
            note: row.get(10)?,
            category_id: row.get(11)?,
            category_name: row.get(12)?,
            tags: Vec::new(),
            ocr_status: row.get(13)?,
            qr_count: row.get(14)?,
            deleted_at: row.get(15)?,
            revision: row.get(16)?,
        })
    })?;

    let mut items = Vec::new();
    for r in rows {
        let mut s = r?;
        s.tags = load_tags_for_screenshot(conn, &s.id)?;
        items.push(s);
    }

    Ok(ListScreenshotsResponse { items, total })
}

pub fn load_tags_for_screenshot(conn: &Connection, screenshot_id: &str) -> AppResult<Vec<TagBadge>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name
         FROM tags t
         JOIN screenshot_tags st ON st.tag_id = t.id
         WHERE st.screenshot_id = ?1
         ORDER BY LOWER(t.name) ASC",
    )?;
    let rows = stmt.query_map(params![screenshot_id], |row| {
        Ok(TagBadge {
            id: row.get(0)?,
            name: row.get(1)?,
        })
    })?;
    let mut tags = Vec::new();
    for r in rows {
        tags.push(r?);
    }
    Ok(tags)
}

pub fn get_screenshot_detail(conn: &Connection, id: &str) -> AppResult<ScreenshotDetail> {
    let row = conn
        .query_row(
            "SELECT s.id, s.filename, s.blob_hash, s.format, s.width, s.height,
                    b.size_bytes, s.imported_at, s.captured_at, s.favorite, s.note,
                    sc.category_id, c.name, sc.assignment_type, sc.reason_code,
                    COALESCE(o.status, 'unavailable'), o.raw_text,
                    tc.corrected_text,
                    (SELECT COUNT(*) FROM qr_codes q WHERE q.screenshot_id = s.id),
                    s.deleted_at, s.revision,
                    (SELECT src.source_path FROM import_sources src WHERE src.screenshot_id = s.id ORDER BY src.created_at DESC LIMIT 1)
             FROM screenshots s
             JOIN blobs b ON b.hash = s.blob_hash
             LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
             LEFT JOIN categories c ON c.id = sc.category_id
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
             WHERE s.id = ?1",
            params![id],
            |row| {
                Ok((
                    ScreenshotSummary {
                        id: row.get(0)?,
                        display_name: row.get(1)?,
                        blob_hash: row.get(2)?,
                        format: row.get(3)?,
                        width: row.get::<_, i64>(4)? as u32,
                        height: row.get::<_, i64>(5)? as u32,
                        size_bytes: row.get(6)?,
                        imported_at: row.get(7)?,
                        captured_at: row.get(8)?,
                        favorite: row.get::<_, i64>(9)? != 0,
                        note: row.get(10)?,
                        category_id: row.get(11)?,
                        category_name: row.get(12)?,
                        tags: Vec::new(),
                        ocr_status: row.get(15)?,
                        qr_count: row.get(18)?,
                        deleted_at: row.get(19)?,
                        revision: row.get(20)?,
                    },
                    row.get::<_, Option<String>>(13)?,
                    row.get::<_, Option<String>>(14)?,
                    row.get::<_, Option<String>>(16)?,
                    row.get::<_, Option<String>>(17)?,
                    row.get::<_, Option<String>>(21)?,
                ))
            },
        )
        .optional()?
        .ok_or_else(|| AppError::not_found("Screenshot not found."))?;

    let (mut summary, assignment_type, reason_code, raw_ocr_text, corrected_text, source_path) = row;
    summary.tags = load_tags_for_screenshot(conn, id)?;

    let mut qr_stmt = conn.prepare(
        "SELECT id, payload_text, payload_type, symbology, decoded_at
         FROM qr_codes WHERE screenshot_id = ?1 ORDER BY ordinal ASC",
    )?;
    let qr_rows = qr_stmt.query_map(params![id], |r| {
        Ok(QrCodeDto {
            id: r.get(0)?,
            payload_text: r.get(1)?,
            payload_type: r.get(2)?,
            symbology: r.get(3)?,
            decoded_at: r.get(4)?,
        })
    })?;
    let mut qr_codes = Vec::new();
    for r in qr_rows {
        qr_codes.push(r?);
    }

    let mut col_stmt = conn.prepare(
        "SELECT c.id, c.name
         FROM collections c
         JOIN collection_items ci ON ci.collection_id = c.id
         WHERE ci.screenshot_id = ?1
         ORDER BY LOWER(c.name) ASC",
    )?;
    let col_rows = col_stmt.query_map(params![id], |r| {
        Ok(CollectionBadge {
            id: r.get(0)?,
            name: r.get(1)?,
        })
    })?;
    let mut collections = Vec::new();
    for r in col_rows {
        collections.push(r?);
    }

    Ok(ScreenshotDetail {
        summary,
        source_path,
        raw_ocr_text,
        corrected_text,
        qr_codes,
        collections,
        assignment_type,
        reason_code,
    })
}

pub fn set_favorite(conn: &Connection, id: &str, favorite: bool) -> AppResult<i64> {
    let now = now_unix_ms();
    let changed = conn.execute(
        "UPDATE screenshots
         SET favorite = ?1, updated_at = ?2, revision = revision + 1
         WHERE id = ?3",
        params![if favorite { 1 } else { 0 }, now, id],
    )?;
    if changed == 0 {
        return Err(AppError::not_found("Screenshot not found."));
    }
    let rev: i64 = conn.query_row(
        "SELECT revision FROM screenshots WHERE id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    Ok(rev)
}

pub fn update_note(conn: &Connection, id: &str, note: &str) -> AppResult<i64> {
    let now = now_unix_ms();
    let changed = conn.execute(
        "UPDATE screenshots
         SET note = ?1, updated_at = ?2, revision = revision + 1
         WHERE id = ?3",
        params![note, now, id],
    )?;
    if changed == 0 {
        return Err(AppError::not_found("Screenshot not found."));
    }
    let rev: i64 = conn.query_row(
        "SELECT revision FROM screenshots WHERE id = ?1",
        params![id],
        |row| row.get(0),
    )?;
    let _ = crate::features::search::sync_screenshot_index(conn, id);
    Ok(rev)
}

pub fn move_to_trash(conn: &mut Connection, ids: &[String]) -> AppResult<usize> {
    let now = now_unix_ms();
    let tx = conn.transaction()?;
    let mut count = 0;
    for id in ids {
        let changed = tx.execute(
            "UPDATE screenshots
             SET deleted_at = ?1, updated_at = ?1, revision = revision + 1
             WHERE id = ?2 AND deleted_at IS NULL",
            params![now, id],
        )?;
        count += changed;
    }
    tx.commit()?;
    for id in ids {
        let _ = crate::features::search::sync_screenshot_index(conn, id);
    }
    Ok(count)
}

pub fn restore_from_trash(conn: &mut Connection, ids: &[String]) -> AppResult<usize> {
    let now = now_unix_ms();
    let tx = conn.transaction()?;
    let mut count = 0;
    for id in ids {
        let changed = tx.execute(
            "UPDATE screenshots
             SET deleted_at = NULL, updated_at = ?1, revision = revision + 1
             WHERE id = ?2 AND deleted_at IS NOT NULL",
            params![now, id],
        )?;
        count += changed;
    }
    tx.commit()?;
    for id in ids {
        let _ = crate::features::search::sync_screenshot_index(conn, id);
    }
    Ok(count)
}

/// Permanently deletes screenshots from the library database and unlinks any
/// managed blob/thumbnail that no longer has any surviving screenshot reference.
/// Never touches external original source files.
pub fn purge_items(
    conn: &mut Connection,
    paths: &crate::infrastructure::filesystem::LibraryPaths,
    ids: &[String],
) -> AppResult<(usize, i64)> {
    let mut affected_hashes = std::collections::HashSet::new();
    let mut deleted_count = 0usize;

    {
        let tx = conn.transaction()?;
        for id in ids {
            let hash_opt: Option<String> = tx
                .query_row(
                    "SELECT blob_hash FROM screenshots WHERE id = ?1",
                    params![id],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(hash) = hash_opt {
                tx.execute("DELETE FROM screenshots WHERE id = ?1", params![id])?;
                affected_hashes.insert(hash);
                deleted_count += 1;
            }
        }
        tx.commit()?;
    }

    let mut reclaimed_bytes = 0i64;
    for hash in affected_hashes {
        let remaining_refs: i64 = conn.query_row(
            "SELECT COUNT(*) FROM screenshots WHERE blob_hash = ?1",
            params![hash],
            |r| r.get(0),
        )?;
        if remaining_refs == 0 {
            let size_bytes: Option<i64> = conn
                .query_row(
                    "SELECT size_bytes FROM blobs WHERE hash = ?1",
                    params![hash],
                    |r| r.get(0),
                )
                .optional()?;
            if let Ok(blob_abs) = paths.blob_abs_path(&hash) {
                if blob_abs.exists() && paths.is_inside_root(&blob_abs) {
                    let _ = std::fs::remove_file(&blob_abs);
                    reclaimed_bytes += size_bytes.unwrap_or(0);
                }
            }
            if let Ok(thumb_abs) = paths.thumbnail_abs_path(&hash, 512) {
                if thumb_abs.exists() && paths.is_inside_root(&thumb_abs) {
                    let _ = std::fs::remove_file(&thumb_abs);
                }
            }
            conn.execute("DELETE FROM blobs WHERE hash = ?1", params![hash])?;
        }
    }

    Ok((deleted_count, reclaimed_bytes))
}

pub fn get_counts(conn: &Connection) -> AppResult<LibraryCounts> {
    let week_ago = now_unix_ms() - 7 * 24 * 60 * 60 * 1000;
    let all: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let recent: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NULL AND imported_at >= ?1",
        params![week_ago],
        |r| r.get(0),
    )?;
    let favorites: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NULL AND favorite = 1",
        [],
        |r| r.get(0),
    )?;
    let duplicates: i64 = conn.query_row(
        "SELECT COUNT(*) FROM (
            SELECT blob_hash FROM screenshots
            WHERE deleted_at IS NULL
            GROUP BY blob_hash
            HAVING COUNT(*) > 1
        )",
        [],
        |r| r.get(0),
    )?;
    let extracted_text: i64 = conn.query_row(
        "SELECT COUNT(*) FROM ocr_results o
         JOIN screenshots s ON s.id = o.screenshot_id
         WHERE s.deleted_at IS NULL AND o.status = 'completed' AND LENGTH(COALESCE(o.raw_text, '')) > 0",
        [],
        |r| r.get(0),
    )?;
    let qr_codes: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT q.screenshot_id) FROM qr_codes q
         JOIN screenshots s ON s.id = q.screenshot_id
         WHERE s.deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    let trash: i64 = conn.query_row(
        "SELECT COUNT(*) FROM screenshots WHERE deleted_at IS NOT NULL",
        [],
        |r| r.get(0),
    )?;
    let total_bytes: i64 = conn.query_row(
        "SELECT COALESCE(SUM(size_bytes), 0) FROM blobs WHERE state = 'ready'",
        [],
        |r| r.get(0),
    )?;

    Ok(LibraryCounts {
        all,
        recent,
        favorites,
        duplicates,
        extracted_text,
        qr_codes,
        trash,
        total_bytes,
    })
}
