//! Persistent SQLite job queue for background processing stages.
//!
//! Jobs are deduplicated via `dedupe_key` so repeat imports or retries never spawn
//! uncontrolled duplicate rows. Failed/cancelled jobs can be re-queued via `retry_job`.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::contracts::AppResult;
use crate::infrastructure::database::now_unix_ms;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobDto {
    pub id: String,
    pub screenshot_id: Option<String>,
    pub kind: String,
    pub state: String,
    pub attempt: i64,
    pub max_attempts: i64,
    pub safe_error_code: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

pub fn enqueue_job(
    conn: &Connection,
    screenshot_id: Option<&str>,
    kind: &str,
    dedupe_key: &str,
    priority: i64,
) -> AppResult<String> {
    let now = now_unix_ms();
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT OR IGNORE INTO jobs
         (id, screenshot_id, kind, dedupe_key, state, priority, attempt, max_attempts, next_run_at, generation, progress, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'queued', ?5, 0, 3, ?6, 0, 0.0, ?6, ?6)",
        params![id, screenshot_id, kind, dedupe_key, priority, now],
    )?;
    Ok(id)
}

pub fn list_jobs(conn: &Connection, limit: i64) -> AppResult<Vec<JobDto>> {
    let bounded = limit.clamp(1, 200);
    let mut stmt = conn.prepare(
        "SELECT id, screenshot_id, kind, state, attempt, max_attempts, safe_error_code, created_at, updated_at
         FROM jobs
         ORDER BY updated_at DESC
         LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![bounded], |r| {
        Ok(JobDto {
            id: r.get(0)?,
            screenshot_id: r.get(1)?,
            kind: r.get(2)?,
            state: r.get(3)?,
            attempt: r.get(4)?,
            max_attempts: r.get(5)?,
            safe_error_code: r.get(6)?,
            created_at: r.get(7)?,
            updated_at: r.get(8)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}

pub fn mark_job_state(
    conn: &Connection,
    job_id: &str,
    state: &str,
    safe_error_code: Option<&str>,
) -> AppResult<()> {
    conn.execute(
        "UPDATE jobs
         SET state = ?1,
             safe_error_code = ?2,
             attempt = CASE WHEN ?1 IN ('succeeded', 'failed') THEN attempt + 1 ELSE attempt END,
             progress = CASE WHEN ?1 = 'succeeded' THEN 1.0 ELSE progress END,
             updated_at = ?3
         WHERE id = ?4",
        params![state, safe_error_code, now_unix_ms(), job_id],
    )?;
    Ok(())
}

pub fn retry_job(conn: &Connection, job_id: &str) -> AppResult<()> {
    let now = now_unix_ms();
    conn.execute(
        "UPDATE jobs
         SET state = 'queued', safe_error_code = NULL, next_run_at = ?1, updated_at = ?1
         WHERE id = ?2 AND state IN ('failed', 'cancelled', 'paused')",
        params![now, job_id],
    )?;
    Ok(())
}

pub fn cancel_job(conn: &Connection, job_id: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE jobs
         SET state = 'cancelled', updated_at = ?1
         WHERE id = ?2 AND state IN ('queued', 'retry_wait', 'paused')",
        params![now_unix_ms(), job_id],
    )?;
    Ok(())
}
