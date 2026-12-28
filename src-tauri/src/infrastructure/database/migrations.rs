//! Ordered, append-only SQLite schema migration runner and default category seeding.
//!
//! Once released, migration SQL files are immutable. Each migration executes inside
//! its own transaction and is recorded in `schema_migrations`.

use rusqlite::{params, Connection};

use crate::contracts::{AppError, AppResult};

struct Migration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "0001_initial_library",
        sql: include_str!("../../../migrations/0001_initial_library.sql"),
    },
    Migration {
        version: 2,
        name: "0002_organization",
        sql: include_str!("../../../migrations/0002_organization.sql"),
    },
    Migration {
        version: 3,
        name: "0003_processing",
        sql: include_str!("../../../migrations/0003_processing.sql"),
    },
    Migration {
        version: 4,
        name: "0004_search_index",
        sql: include_str!("../../../migrations/0004_search_index.sql"),
    },
    Migration {
        version: 5,
        name: "0005_settings_and_imports",
        sql: include_str!("../../../migrations/0005_settings_and_imports.sql"),
    },
    Migration {
        version: 6,
        name: "0006_m4_features",
        sql: include_str!("../../../migrations/0006_m4_features.sql"),
    },
];

pub const CURRENT_SCHEMA_VERSION: i64 = 6;

pub fn run_migrations(conn: &mut Connection) -> AppResult<i64> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at INTEGER NOT NULL
        );",
    )?;

    let now = now_unix_ms();

    for migration in MIGRATIONS {
        let already_applied: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
                params![migration.version],
                |row| row.get(0),
            )
            .unwrap_or(false);

        if already_applied {
            continue;
        }

        let tx = conn.transaction()?;
        tx.execute_batch(migration.sql)
            .map_err(|e| AppError::internal(format!("Migration {} failed: {e}", migration.name)))?;
        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            params![migration.version, migration.name, now],
        )?;
        tx.commit()?;
    }

    seed_default_categories(conn, now)?;

    let current: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;
    Ok(current)
}

fn seed_default_categories(conn: &Connection, now: i64) -> AppResult<()> {
    const DEFAULTS: &[(&str, &str)] = &[
        ("development", "Code / Development"),
        ("errors", "Errors"),
        ("conversations", "Conversations"),
        ("receipts", "Receipts"),
        ("documents", "Documents"),
        ("websites", "Websites"),
        ("design", "Design"),
        ("products", "Products"),
        ("learning", "Learning"),
        ("maps", "Maps"),
        ("charts", "Charts"),
        ("qr", "QR Codes"),
        ("uncategorized", "Uncategorized"),
    ];

    for (key, name) in DEFAULTS {
        let normalized = name.to_lowercase();
        let id = format!("cat-{key}");
        conn.execute(
            "INSERT OR IGNORE INTO categories (id, name, normalized_name, system_key, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![id, name, normalized, key, now],
        )?;
    }

    Ok(())
}

pub fn now_unix_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
