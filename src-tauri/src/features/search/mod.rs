//! Derived SQLite FTS5 full-text search index synchronization and safe query building.
//!
//! Trashed screenshots are excluded from the live `screenshot_search` table so
//! default searches never leak deleted items. All user input passes through
//! `build_safe_fts_query` before binding to `MATCH` to prevent operator injection.

use rusqlite::{params, Connection, OptionalExtension};

use crate::contracts::AppResult;

/// Rebuilds or updates a single screenshot's row in the derived FTS5 index.
/// Trashed screenshots are excluded from the live search index.
pub fn sync_screenshot_index(conn: &Connection, screenshot_id: &str) -> AppResult<()> {
    let row: Option<(String, Option<i64>, String, String, String, String, String)> = conn
        .query_row(
            "SELECT s.filename,
                    s.deleted_at,
                    COALESCE(c.name, ''),
                    s.note,
                    COALESCE(o.raw_text, ''),
                    COALESCE(tc.corrected_text, ''),
                    COALESCE((
                        SELECT GROUP_CONCAT(t.name, ' ')
                        FROM screenshot_tags st
                        JOIN tags t ON t.id = st.tag_id
                        WHERE st.screenshot_id = s.id
                    ), '')
             FROM screenshots s
             LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
             LEFT JOIN categories c ON c.id = sc.category_id
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
             WHERE s.id = ?1",
            params![screenshot_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                ))
            },
        )
        .optional()?;

    let existing_rowid: Option<i64> = conn
        .query_row(
            "SELECT rowid FROM screenshot_search_map WHERE screenshot_id = ?1",
            params![screenshot_id],
            |r| r.get(0),
        )
        .optional()?;

    let Some((filename, deleted_at, category_text, note_text, raw_ocr_text, corrected_text, tags_text)) = row
    else {
        if let Some(rid) = existing_rowid {
            conn.execute("DELETE FROM screenshot_search WHERE rowid = ?1", params![rid])?;
            conn.execute(
                "DELETE FROM screenshot_search_map WHERE screenshot_id = ?1",
                params![screenshot_id],
            )?;
        }
        return Ok(());
    };

    if deleted_at.is_some() {
        if let Some(rid) = existing_rowid {
            conn.execute("DELETE FROM screenshot_search WHERE rowid = ?1", params![rid])?;
        }
        return Ok(());
    }

    let rid = if let Some(rid) = existing_rowid {
        conn.execute("DELETE FROM screenshot_search WHERE rowid = ?1", params![rid])?;
        rid
    } else {
        conn.execute(
            "INSERT INTO screenshot_search_map (screenshot_id) VALUES (?1)",
            params![screenshot_id],
        )?;
        conn.last_insert_rowid()
    };

    conn.execute(
        "INSERT INTO screenshot_search (
            rowid, screenshot_id, filename, folder_label, tags_text,
            category_text, note_text, raw_ocr_text, corrected_text
         ) VALUES (?1, ?2, ?3, '', ?4, ?5, ?6, ?7, ?8)",
        params![
            rid,
            screenshot_id,
            filename,
            tags_text,
            category_text,
            note_text,
            raw_ocr_text,
            corrected_text
        ],
    )?;

    Ok(())
}

/// Safely converts plain user text into an FTS5 MATCH query treating tokens as
/// literal prefix terms (no arbitrary FTS operators or injection).
pub fn build_safe_fts_query(raw: &str) -> Option<String> {
    let tokens: Vec<String> = raw
        .split_whitespace()
        .take(12)
        .map(|t| {
            let cleaned: String = t
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '_' || *c == '-')
                .collect();
            cleaned
        })
        .filter(|t| !t.is_empty())
        .map(|t| format!("\"{t}\"*"))
        .collect();

    if tokens.is_empty() {
        None
    } else {
        Some(tokens.join(" AND "))
    }
}

pub fn rebuild_search_index(conn: &mut Connection) -> AppResult<usize> {
    conn.execute_batch(
        "DELETE FROM screenshot_search;
         DELETE FROM screenshot_search_map;",
    )?;
    let ids: Vec<String> = {
        let mut stmt =
            conn.prepare("SELECT id FROM screenshots WHERE deleted_at IS NULL ORDER BY imported_at DESC")?;
        let rows = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    let count = ids.len();
    for id in &ids {
        sync_screenshot_index(conn, id)?;
    }
    Ok(count)
}
