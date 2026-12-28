use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotSummary {
    pub id: String,
    pub display_name: String,
    pub blob_hash: String,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: i64,
    pub imported_at: i64,
    pub captured_at: Option<i64>,
    pub favorite: bool,
    pub note: String,
    pub category_id: Option<String>,
    pub category_name: Option<String>,
    pub tags: Vec<TagBadge>,
    pub ocr_status: String,
    pub qr_count: i64,
    pub deleted_at: Option<i64>,
    pub revision: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TagBadge {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenshotDetail {
    pub summary: ScreenshotSummary,
    pub source_path: Option<String>,
    pub raw_ocr_text: Option<String>,
    pub corrected_text: Option<String>,
    pub qr_codes: Vec<QrCodeDto>,
    pub collections: Vec<CollectionBadge>,
    pub assignment_type: Option<String>,
    pub reason_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrCodeDto {
    pub id: String,
    pub payload_text: String,
    pub payload_type: String,
    pub symbology: String,
    pub decoded_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionBadge {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListFilter {
    pub query: Option<String>,
    pub favorites_only: Option<bool>,
    pub category_id: Option<String>,
    pub tag_id: Option<String>,
    pub collection_id: Option<String>,
    pub format: Option<String>,
    pub include_trashed: Option<bool>,
    pub only_trashed: Option<bool>,
    pub has_qr: Option<bool>,
    pub has_ocr: Option<bool>,
    pub from_timestamp: Option<i64>,
    pub to_timestamp: Option<i64>,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListScreenshotsResponse {
    pub items: Vec<ScreenshotSummary>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCounts {
    pub all: i64,
    pub recent: i64,
    pub favorites: i64,
    pub duplicates: i64,
    pub extracted_text: i64,
    pub qr_codes: i64,
    pub trash: i64,
    pub total_bytes: i64,
}
