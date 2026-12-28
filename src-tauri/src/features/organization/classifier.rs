//! Deterministic rule-based screenshot categorization.
//!
//! Evaluates QR presence, filenames, extracted OCR text, user-edited text, and
//! notes in priority order. Always preserves rows marked `assignment_type = 'manual'`.

use rusqlite::{params, Connection};

use crate::contracts::AppResult;
use crate::features::search::sync_screenshot_index;
use crate::infrastructure::database::now_unix_ms;

/// Deterministic rule-based category classifier using filename, OCR text,
/// user-edited text, notes, and QR code presence.
/// Returns `(category_id, reason_code)`.
pub fn classify_content(
    filename: &str,
    text: &str,
    has_qr: bool,
) -> (&'static str, &'static str) {
    if has_qr {
        return ("cat-qr", "qr_detected");
    }

    let combined = format!("{} {}", filename, text).to_ascii_lowercase();

    let matches_any = |words: &[&str]| words.iter().any(|w| combined.contains(w));

    if matches_any(&[
        "invoice", "receipt", "subtotal", "tax", "payment", "order #", "order id", "total:", "₹",
        "paid", "billing",
    ]) {
        return ("cat-receipts", "text_keyword");
    }

    if matches_any(&[
        "error", "exception", "traceback", "stack trace", "failed", "fatal", "undefined is not",
        "syntaxerror", "typeerror", "panic", "crash", "bug",
    ]) {
        return ("cat-errors", "text_keyword");
    }

    if matches_any(&[
        "github", "const ", "function ", "import ", "export ", "def ", "class ", "fn ", "cargo",
        "npm ", "pnpm ", "git ", "terminal", "powershell", "vscode", "console.", "select ",
        "commit", "pull request", "repository", "code",
    ]) {
        return ("cat-development", "text_keyword");
    }

    if matches_any(&[
        "analytics", "dashboard", "search console", "impressions", "clicks", "metrics", "chart",
        "graph", "revenue", "sessions", "indexing", "growth",
    ]) {
        return ("cat-charts", "text_keyword");
    }

    if matches_any(&[
        "figma", "wireframe", "mockup", "album cover", "artwork", "typography", "palette",
        "design", "layout", "illustration", "canva",
    ]) {
        return ("cat-design", "text_keyword");
    }

    if matches_any(&[
        "price", "add to cart", "buy now", "storefront", "shop", "product", "checkout", "wishlist",
        "delivery", "amazon", "flipkart",
    ]) {
        return ("cat-products", "text_keyword");
    }

    if matches_any(&[
        "whatsapp", "slack", "discord", "telegram", "reply", "sent you a message", "chat",
        "conversation", "dm ", "inbox",
    ]) {
        return ("cat-conversations", "text_keyword");
    }

    if matches_any(&[
        "maps", "directions", "km away", "min drive", "latitude", "longitude", "street", "route",
    ]) {
        return ("cat-maps", "text_keyword");
    }

    if matches_any(&[
        "documentation", "tutorial", "chapter", "lesson", "course", "wiki", "notes", "summary",
        "guide", "learn", "paper", "article",
    ]) {
        return ("cat-learning", "text_keyword");
    }

    if matches_any(&[
        "document", "agreement", "policy", "certificate", "form", "application", "statement",
        "report", "contract", "pdf",
    ]) {
        return ("cat-documents", "text_keyword");
    }

    if matches_any(&[
        "http://", "https://", "www.", ".com", ".org", ".io", ".dev", "browser", "search",
    ]) {
        return ("cat-websites", "text_keyword");
    }

    ("cat-uncategorized", "default")
}

/// Automatically classifies all non-trashed screenshots that do not have a manual
/// category override. Returns the number of screenshots whose category changed.
pub fn auto_categorize_all(conn: &Connection) -> AppResult<usize> {
    let mut stmt = conn.prepare(
        "SELECT s.id,
                s.filename,
                COALESCE(o.raw_text, '') || ' ' || COALESCE(tc.corrected_text, '') || ' ' || s.note,
                EXISTS(SELECT 1 FROM qr_codes q WHERE q.screenshot_id = s.id),
                COALESCE(sc.category_id, ''),
                COALESCE(sc.assignment_type, 'auto')
         FROM screenshots s
         LEFT JOIN ocr_results o ON o.screenshot_id = s.id
         LEFT JOIN text_corrections tc ON tc.screenshot_id = s.id
         LEFT JOIN screenshot_categories sc ON sc.screenshot_id = s.id
         WHERE s.deleted_at IS NULL",
    )?;

    let rows: Vec<(String, String, String, bool, String, String)> = stmt
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get::<_, i64>(3)? != 0,
                r.get(4)?,
                r.get(5)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let now = now_unix_ms();
    let mut updated = 0usize;

    for (id, filename, text, has_qr, current_cat, assignment_type) in rows {
        if assignment_type == "manual" {
            continue;
        }
        let (new_cat, reason) = classify_content(&filename, &text, has_qr);
        if new_cat != current_cat {
            conn.execute(
                "INSERT INTO screenshot_categories (screenshot_id, category_id, assignment_type, reason_code, rule_version, assigned_at)
                 VALUES (?1, ?2, 'auto', ?3, 2, ?4)
                 ON CONFLICT(screenshot_id) DO UPDATE SET
                   category_id = excluded.category_id,
                   assignment_type = 'auto',
                   reason_code = excluded.reason_code,
                   rule_version = excluded.rule_version,
                   assigned_at = excluded.assigned_at",
                params![id, new_cat, reason, now],
            )?;
            let _ = sync_screenshot_index(conn, &id);
            updated += 1;
        }
    }

    Ok(updated)
}
