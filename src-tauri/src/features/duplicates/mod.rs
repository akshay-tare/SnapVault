use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::contracts::AppResult;
use crate::features::library::dto::ScreenshotSummary;
use crate::features::library::repository::load_tags_for_screenshot;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroupDto {
    pub blob_hash: String,
    pub size_bytes: i64,
    pub item_count: i64,
    pub logical_duplicate_bytes: i64,
    pub items: Vec<ScreenshotSummary>,
}

pub fn list_duplicate_groups(conn: &Connection) -> AppResult<Vec<DuplicateGroupDto>> {
    let mut group_stmt = conn.prepare(
        "SELECT s.blob_hash, b.size_bytes, COUNT(*) AS cnt
         FROM screenshots s
         JOIN blobs b ON b.hash = s.blob_hash
         WHERE s.deleted_at IS NULL
         GROUP BY s.blob_hash, b.size_bytes
         HAVING COUNT(*) > 1
         ORDER BY (COUNT(*) - 1) * b.size_bytes DESC, cnt DESC",
    )?;

    let groups: Vec<(String, i64, i64)> = group_stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<Result<Vec<_>, _>>()?;

    let mut result = Vec::with_capacity(groups.len());
    for (hash, size_bytes, cnt) in groups {
        let mut item_stmt = conn.prepare(
            "SELECT s.id, s.filename, s.blob_hash, s.format, s.width, s.height,
                    b.size_bytes, s.imported_at, s.captured_at, s.favorite, s.note,
                    sc.category_id, c.name,
                    COALESCE(o.status, 'unavailable'),
                    (SELECT COUNT(*) FROM qr_codes q WHERE q.screenshot_id = s.id),
                    s.deleted_at, s.revision
             FROM screenshots s
             JOIN blobs b ON b.hash = s.blob_hash
             LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
             LEFT JOIN categories c ON c.id = sc.category_id
             LEFT JOIN ocr_results o ON o.screenshot_id = s.id
             WHERE s.deleted_at IS NULL AND s.blob_hash = ?1
             ORDER BY s.imported_at ASC, s.id ASC",
        )?;

        let rows = item_stmt.query_map(params![hash], |row| {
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

        result.push(DuplicateGroupDto {
            blob_hash: hash,
            size_bytes,
            item_count: cnt,
            logical_duplicate_bytes: (cnt - 1) * size_bytes,
            items,
        });
    }

    Ok(result)
}
