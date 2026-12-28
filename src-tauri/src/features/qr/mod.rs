//! Offline QR code decoding (pure-Rust `rxing`) and safe payload classification.
//!
//! Payloads are classified into `url` (http/https), `unknown` (Wi-Fi/payment/OTP/vCard),
//! or `text`. Decoded payloads are strictly inert data and are never executed automatically.

use std::path::Path;

use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::contracts::AppResult;
use crate::features::library::dto::QrCodeDto;
use crate::infrastructure::database::now_unix_ms;

pub fn classify_payload(payload: &str) -> &'static str {
    let trimmed = payload.trim().to_ascii_lowercase();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        "url"
    } else if trimmed.starts_with("wifi:")
        || trimmed.starts_with("upi://")
        || trimmed.starts_with("otpauth://")
        || trimmed.starts_with("begin:vcard")
    {
        "unknown"
    } else {
        "text"
    }
}

/// Decodes QR codes locally from an image file using pure-Rust `rxing`.
/// Never executes or opens decoded payloads.
pub fn decode_and_store_qr(
    conn: &Connection,
    screenshot_id: &str,
    image_path: &Path,
) -> AppResult<Vec<QrCodeDto>> {
    let path_str = image_path.to_string_lossy().to_string();
    let decoded = rxing::helpers::detect_multiple_in_file(&path_str);

    let results = match decoded {
        Ok(list) => list,
        Err(_) => return Ok(Vec::new()),
    };

    let now = now_unix_ms();
    let mut stored = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for (idx, res) in results.into_iter().enumerate() {
        let text = res.getText().to_string();
        if text.is_empty() || !seen.insert(text.clone()) {
            continue;
        }
        let payload_type = classify_payload(&text);
        let id = Uuid::new_v4().to_string();
        let symbology = format!("{:?}", res.getBarcodeFormat()).to_lowercase();

        let _ = conn.execute(
            "INSERT OR REPLACE INTO qr_codes
             (id, screenshot_id, payload_text, payload_type, symbology, ordinal, decoder_version, decoded_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'rxing-v1', ?7)",
            params![id, screenshot_id, text, payload_type, symbology, idx as i64, now],
        );

        stored.push(QrCodeDto {
            id,
            payload_text: text,
            payload_type: payload_type.to_string(),
            symbology,
            decoded_at: now,
        });
    }

    Ok(stored)
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrLibraryItemDto {
    pub id: String,
    pub screenshot_id: String,
    pub display_name: String,
    pub payload_text: String,
    pub payload_type: String,
    pub symbology: String,
    pub decoded_at: i64,
}

pub fn list_qr_library_items(conn: &Connection) -> AppResult<Vec<QrLibraryItemDto>> {
    let mut stmt = conn.prepare(
        "SELECT q.id, q.screenshot_id, s.filename, q.payload_text, q.payload_type, q.symbology, q.decoded_at
         FROM qr_codes q
         JOIN screenshots s ON s.id = q.screenshot_id
         WHERE s.deleted_at IS NULL
         ORDER BY q.decoded_at DESC, q.ordinal ASC
         LIMIT 200",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(QrLibraryItemDto {
            id: r.get(0)?,
            screenshot_id: r.get(1)?,
            display_name: r.get(2)?,
            payload_text: r.get(3)?,
            payload_type: r.get(4)?,
            symbology: r.get(5)?,
            decoded_at: r.get(6)?,
        })
    })?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r?);
    }
    Ok(out)
}
