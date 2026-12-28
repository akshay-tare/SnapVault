use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::contracts::{AppError, AppResult};
use crate::infrastructure::database::now_unix_ms;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryDto {
    pub id: String,
    pub name: String,
    pub system_key: Option<String>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagDto {
    pub id: String,
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionDto {
    pub id: String,
    pub name: String,
    pub description: String,
    pub count: i64,
    pub created_at: i64,
}

pub fn list_categories(conn: &Connection) -> AppResult<Vec<CategoryDto>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.system_key,
                COUNT(s.id) AS count
         FROM categories c
         LEFT JOIN screenshot_categories sc ON sc.category_id = c.id
         LEFT JOIN screenshots s ON s.id = sc.screenshot_id AND s.deleted_at IS NULL
         GROUP BY c.id
         ORDER BY LOWER(c.name) ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(CategoryDto {
            id: r.get(0)?,
            name: r.get(1)?,
            system_key: r.get(2)?,
            count: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn list_tags(conn: &Connection) -> AppResult<Vec<TagDto>> {
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name,
                COUNT(s.id) AS count
         FROM tags t
         LEFT JOIN screenshot_tags st ON st.tag_id = t.id
         LEFT JOIN screenshots s ON s.id = st.screenshot_id AND s.deleted_at IS NULL
         GROUP BY t.id
         ORDER BY LOWER(t.name) ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(TagDto {
            id: r.get(0)?,
            name: r.get(1)?,
            count: r.get(2)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn create_or_get_tag(conn: &Connection, name: &str) -> AppResult<TagDto> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Tag name cannot be empty."));
    }
    let normalized = trimmed.to_lowercase();
    if let Ok(existing) = conn.query_row(
        "SELECT id, name FROM tags WHERE normalized_name = ?1",
        params![normalized],
        |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
    ) {
        return Ok(TagDto {
            id: existing.0,
            name: existing.1,
            count: 0,
        });
    }

    let id = Uuid::new_v4().to_string();
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO tags (id, name, normalized_name, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, trimmed, normalized, now],
    )?;
    Ok(TagDto {
        id,
        name: trimmed.to_string(),
        count: 0,
    })
}

pub fn add_tag_to_screenshot(conn: &Connection, screenshot_id: &str, tag_name: &str) -> AppResult<TagDto> {
    let tag = create_or_get_tag(conn, tag_name)?;
    conn.execute(
        "INSERT OR IGNORE INTO screenshot_tags (screenshot_id, tag_id) VALUES (?1, ?2)",
        params![screenshot_id, tag.id],
    )?;
    let _ = crate::features::search::sync_screenshot_index(conn, screenshot_id);
    Ok(tag)
}

pub fn remove_tag_from_screenshot(conn: &Connection, screenshot_id: &str, tag_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM screenshot_tags WHERE screenshot_id = ?1 AND tag_id = ?2",
        params![screenshot_id, tag_id],
    )?;
    let _ = crate::features::search::sync_screenshot_index(conn, screenshot_id);
    Ok(())
}

pub fn rename_tag(conn: &Connection, tag_id: &str, new_name: &str) -> AppResult<()> {
    let trimmed = new_name.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Tag name cannot be empty."));
    }
    let normalized = trimmed.to_lowercase();
    let affected: Vec<String> = {
        let mut stmt =
            conn.prepare("SELECT screenshot_id FROM screenshot_tags WHERE tag_id = ?1")?;
        let rows = stmt
            .query_map(params![tag_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    conn.execute(
        "UPDATE tags SET name = ?1, normalized_name = ?2 WHERE id = ?3",
        params![trimmed, normalized, tag_id],
    )?;
    for sid in affected {
        let _ = crate::features::search::sync_screenshot_index(conn, &sid);
    }
    Ok(())
}

pub fn delete_tag(conn: &Connection, tag_id: &str) -> AppResult<()> {
    let affected: Vec<String> = {
        let mut stmt =
            conn.prepare("SELECT screenshot_id FROM screenshot_tags WHERE tag_id = ?1")?;
        let rows = stmt
            .query_map(params![tag_id], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    conn.execute("DELETE FROM tags WHERE id = ?1", params![tag_id])?;
    for sid in affected {
        let _ = crate::features::search::sync_screenshot_index(conn, &sid);
    }
    Ok(())
}

pub fn set_category(conn: &Connection, screenshot_id: &str, category_id: &str) -> AppResult<()> {
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO screenshot_categories (screenshot_id, category_id, assignment_type, reason_code, assigned_at)
         VALUES (?1, ?2, 'manual', 'user_override', ?3)
         ON CONFLICT(screenshot_id) DO UPDATE SET
           category_id = excluded.category_id,
           assignment_type = 'manual',
           reason_code = 'user_override',
           assigned_at = excluded.assigned_at",
        params![screenshot_id, category_id, now],
    )?;
    let _ = crate::features::search::sync_screenshot_index(conn, screenshot_id);
    Ok(())
}

pub fn list_collections(conn: &Connection) -> AppResult<Vec<CollectionDto>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.description, c.created_at,
                COUNT(s.id) AS count
         FROM collections c
         LEFT JOIN collection_items ci ON ci.collection_id = c.id
         LEFT JOIN screenshots s ON s.id = ci.screenshot_id AND s.deleted_at IS NULL
         GROUP BY c.id
         ORDER BY LOWER(c.name) ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(CollectionDto {
            id: r.get(0)?,
            name: r.get(1)?,
            description: r.get(2)?,
            created_at: r.get(3)?,
            count: r.get(4)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn create_collection(conn: &Connection, name: &str, description: &str) -> AppResult<CollectionDto> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Collection name cannot be empty."));
    }
    let id = Uuid::new_v4().to_string();
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO collections (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, trimmed, description.trim(), now],
    )?;
    Ok(CollectionDto {
        id,
        name: trimmed.to_string(),
        description: description.trim().to_string(),
        count: 0,
        created_at: now,
    })
}

pub fn delete_collection(conn: &Connection, collection_id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM collections WHERE id = ?1", params![collection_id])?;
    Ok(())
}

pub fn add_to_collection(conn: &Connection, collection_id: &str, screenshot_ids: &[String]) -> AppResult<usize> {
    let now = now_unix_ms();
    let mut added = 0usize;
    for sid in screenshot_ids {
        added += conn.execute(
            "INSERT OR IGNORE INTO collection_items (collection_id, screenshot_id, position, added_at)
             VALUES (?1, ?2, 0, ?3)",
            params![collection_id, sid, now],
        )?;
    }
    Ok(added)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartCollectionDto {
    pub id: String,
    pub name: String,
    pub filter_json: String,
    pub created_at: i64,
}

pub fn list_smart_collections(conn: &Connection) -> AppResult<Vec<SmartCollectionDto>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, filter_json, created_at FROM smart_collections ORDER BY LOWER(name) ASC",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(SmartCollectionDto {
            id: r.get(0)?,
            name: r.get(1)?,
            filter_json: r.get(2)?,
            created_at: r.get(3)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn create_smart_collection(
    conn: &Connection,
    name: &str,
    filter_json: &str,
) -> AppResult<SmartCollectionDto> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_input("Smart collection name cannot be empty."));
    }
    let id = Uuid::new_v4().to_string();
    let now = now_unix_ms();
    conn.execute(
        "INSERT INTO smart_collections (id, name, filter_json, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, trimmed, filter_json, now],
    )?;
    Ok(SmartCollectionDto {
        id,
        name: trimmed.to_string(),
        filter_json: filter_json.to_string(),
        created_at: now,
    })
}

pub fn delete_smart_collection(conn: &Connection, id: &str) -> AppResult<()> {
    conn.execute("DELETE FROM smart_collections WHERE id = ?1", params![id])?;
    Ok(())
}
