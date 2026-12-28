//! Exact (SHA-256) and visually similar (64-bit perceptual dHash) duplicate grouping.
//!
//! Duplicate review is strictly non-destructive: groups are read-only proposals
//! until the user explicitly selects records to tag, group, or move to Trash.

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

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarGroupDto {
    pub anchor_hash: String,
    pub max_distance: u32,
    pub item_count: usize,
    pub items: Vec<ScreenshotSummary>,
}

/// Computes perceptual dHashes for any unhashed ready blobs (bounded batch)
/// and returns visually similar groups with distinct SHA-256 hashes.
pub fn list_similar_groups(
    conn: &Connection,
    lib_paths: &crate::infrastructure::filesystem::LibraryPaths,
    max_distance: u32,
) -> AppResult<Vec<SimilarGroupDto>> {
    // 1. Backfill missing dHash values for up to 200 blobs per call
    let unhashed: Vec<String> = {
        let mut stmt = conn.prepare(
            "SELECT hash FROM blobs WHERE state = 'ready' AND phash IS NULL LIMIT 200",
        )?;
        let rows = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };

    for hash in unhashed {
        if let Ok(abs) = lib_paths.blob_abs_path(&hash) {
            if let Ok(phash) = crate::infrastructure::imaging::compute_dhash(&abs) {
                let _ = conn.execute(
                    "UPDATE blobs SET phash = ?1 WHERE hash = ?2",
                    params![phash, hash],
                );
            }
        }
    }

    // 2. Load live screenshots that have a phash
    let mut stmt = conn.prepare(
        "SELECT s.id, s.filename, s.blob_hash, s.format, s.width, s.height,
                b.size_bytes, s.imported_at, s.captured_at, s.favorite, s.note,
                sc.category_id, c.name,
                COALESCE(o.status, 'unavailable'),
                (SELECT COUNT(*) FROM qr_codes q WHERE q.screenshot_id = s.id),
                s.deleted_at, s.revision, b.phash
         FROM screenshots s
         JOIN blobs b ON b.hash = s.blob_hash
         LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
         LEFT JOIN categories c ON c.id = sc.category_id
         LEFT JOIN ocr_results o ON o.screenshot_id = s.id
         WHERE s.deleted_at IS NULL AND b.phash IS NOT NULL
         ORDER BY s.imported_at DESC
         LIMIT 500",
    )?;

    let rows = stmt.query_map([], |row| {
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
                ocr_status: row.get(13)?,
                qr_count: row.get(14)?,
                deleted_at: row.get(15)?,
                revision: row.get(16)?,
            },
            row.get::<_, String>(17)?,
        ))
    })?;

    let mut entries: Vec<(ScreenshotSummary, String)> = Vec::new();
    for r in rows {
        let (mut s, phash) = r?;
        s.tags = load_tags_for_screenshot(conn, &s.id)?;
        entries.push((s, phash));
    }

    // 3. Greedy clustering by Hamming distance across distinct SHA-256 blobs
    let mut visited = vec![false; entries.len()];
    let mut groups = Vec::new();

    for i in 0..entries.len() {
        if visited[i] {
            continue;
        }
        visited[i] = true;
        let anchor_phash = entries[i].1.clone();
        let anchor_blob = entries[i].0.blob_hash.clone();
        let mut group_items = vec![entries[i].0.clone()];
        let mut distinct_blobs = std::collections::HashSet::new();
        distinct_blobs.insert(anchor_blob.clone());

        for j in (i + 1)..entries.len() {
            if visited[j] {
                continue;
            }
            if let Some(dist) =
                crate::infrastructure::imaging::hamming_distance_hex(&anchor_phash, &entries[j].1)
            {
                if dist <= max_distance {
                    visited[j] = true;
                    distinct_blobs.insert(entries[j].0.blob_hash.clone());
                    group_items.push(entries[j].0.clone());
                }
            }
        }

        if distinct_blobs.len() > 1 {
            groups.push(SimilarGroupDto {
                anchor_hash: anchor_phash,
                max_distance,
                item_count: group_items.len(),
                items: group_items,
            });
        }
    }

    Ok(groups)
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
