use std::path::PathBuf;

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::app::bootstrap::{open_library, save_bootstrap};
use crate::app::state::{AppState, BootstrapConfig};
use crate::contracts::{AppError, AppResult};
use crate::features::duplicates::{self, DuplicateGroupDto};
use crate::features::imports::{self, ImportBatchResult};
use crate::features::library::dto::{
    LibraryCounts, ListFilter, ListScreenshotsResponse, ScreenshotDetail,
};
use crate::features::library::repository as library_repo;
use crate::features::organization::{self, CategoryDto, CollectionDto, TagDto};
use crate::infrastructure::database::CURRENT_SCHEMA_VERSION;
use crate::infrastructure::imaging::generate_thumbnail;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppStateDto {
    pub initialized: bool,
    pub library_id: Option<String>,
    pub library_path: Option<String>,
    pub suggested_library_path: String,
    pub suggested_screenshots_folder: Option<String>,
    pub schema_version: i64,
    pub ocr_available: bool,
}

fn default_library_path() -> String {
    if let Some(user_dirs) = directories::UserDirs::new() {
        if let Some(pics) = user_dirs.picture_dir() {
            return pics.join("SnapVault Library").to_string_lossy().to_string();
        }
        return user_dirs
            .home_dir()
            .join("SnapVault Library")
            .to_string_lossy()
            .to_string();
    }
    directories::ProjectDirs::from("com", "snapvault", "SnapVault")
        .map(|d| d.data_local_dir().join("Library").to_string_lossy().to_string())
        .unwrap_or_default()
}

fn default_screenshots_folder() -> Option<String> {
    let user_dirs = directories::UserDirs::new()?;
    let pics = user_dirs.picture_dir()?;
    let screenshots = pics.join("Screenshots");
    Some(screenshots.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_app_state(state: State<'_, AppState>) -> AppResult<AppStateDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let suggested_library_path = default_library_path();
    let suggested_screenshots_folder = default_screenshots_folder();
    match guard.as_ref() {
        Some(lib) => Ok(AppStateDto {
            initialized: true,
            library_id: Some(lib.id.clone()),
            library_path: Some(lib.paths.root.to_string_lossy().to_string()),
            suggested_library_path,
            suggested_screenshots_folder,
            schema_version: CURRENT_SCHEMA_VERSION,
            ocr_available: crate::features::ocr::is_tesseract_available(),
        }),
        None => Ok(AppStateDto {
            initialized: false,
            library_id: None,
            library_path: None,
            suggested_library_path,
            suggested_screenshots_folder,
            schema_version: CURRENT_SCHEMA_VERSION,
            ocr_available: crate::features::ocr::is_tesseract_available(),
        }),
    }
}

#[tauri::command]
pub fn initialize_library(
    app: AppHandle,
    state: State<'_, AppState>,
    library_path: String,
    create_if_missing: bool,
) -> AppResult<AppStateDto> {
    let trimmed = library_path.trim();
    let target = if trimmed.is_empty() {
        default_library_path()
    } else {
        trimmed.to_string()
    };
    if target.is_empty() {
        return Err(AppError::invalid_input("Library folder path cannot be empty."));
    }
    let root = PathBuf::from(&target);
    let lib = open_library(&root, create_if_missing)?;
    let dto = AppStateDto {
        initialized: true,
        library_id: Some(lib.id.clone()),
        library_path: Some(lib.paths.root.to_string_lossy().to_string()),
        suggested_library_path: default_library_path(),
        suggested_screenshots_folder: default_screenshots_folder(),
        schema_version: CURRENT_SCHEMA_VERSION,
        ocr_available: crate::features::ocr::is_tesseract_available(),
    };

    save_bootstrap(&BootstrapConfig {
        library_id: lib.id.clone(),
        library_path: lib.paths.root.to_string_lossy().to_string(),
    })?;

    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    *guard = Some(lib);

    let _ = app.emit("library:changed", &dto.library_id);
    Ok(dto)
}

#[tauri::command]
pub fn list_screenshots(
    state: State<'_, AppState>,
    filter: ListFilter,
) -> AppResult<ListScreenshotsResponse> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    library_repo::list_screenshots(&lib.conn, &filter)
}

#[tauri::command]
pub fn get_screenshot(state: State<'_, AppState>, id: String) -> AppResult<ScreenshotDetail> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    library_repo::get_screenshot_detail(&lib.conn, &id)
}

#[tauri::command]
pub fn get_library_counts(state: State<'_, AppState>) -> AppResult<LibraryCounts> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    library_repo::get_counts(&lib.conn)
}

#[tauri::command]
pub async fn get_image_data_url(
    state: State<'_, AppState>,
    id: String,
    variant: String,
) -> AppResult<String> {
    // 1. Lock Mutex ONLY for the fast SQLite path lookup, then release immediately
    //    so concurrent UI queries and other thumbnails never block each other.
    let (blob_path, thumb_path, format) = {
        let guard = state
            .active
            .lock()
            .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
        let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;

        let (blob_hash, format): (String, String) = lib
            .conn
            .query_row(
                "SELECT blob_hash, format FROM screenshots WHERE id = ?1",
                rusqlite::params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| AppError::not_found("Screenshot not found."))?;

        (
            lib.paths.blob_abs_path(&blob_hash)?,
            lib.paths.thumbnail_abs_path(&blob_hash, 512)?,
            format,
        )
    };

    // 2. Perform all disk I/O, decoding, thumbnailing, and base64 on a blocking worker thread
    tauri::async_runtime::spawn_blocking(move || {
        if !blob_path.exists() {
            return Err(AppError::not_found("Managed image file is missing."));
        }

        let (target_path, mime) = if variant == "thumbnail" {
            if !thumb_path.exists() {
                let _ = generate_thumbnail(&blob_path, &thumb_path, 512);
            }
            if thumb_path.exists() {
                (thumb_path, "image/webp")
            } else {
                (blob_path, mime_for_format(&format))
            }
        } else {
            (blob_path, mime_for_format(&format))
        };

        let bytes = std::fs::read(&target_path)?;
        let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
        Ok(format!("data:{mime};base64,{encoded}"))
    })
    .await
    .map_err(|_| AppError::internal("Image worker task failed."))?
}

fn mime_for_format(format: &str) -> &'static str {
    match format.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpeg" | "jpg" => "image/jpeg",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn start_import(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    source_kind: Option<String>,
) -> AppResult<ImportBatchResult> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    let kind = source_kind.unwrap_or_else(|| "manual".to_string());
    let result = imports::import_files(&mut lib.conn, &lib.paths, &paths, &kind)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(result)
}

#[tauri::command]
pub fn set_favorite(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    favorite: bool,
) -> AppResult<i64> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let rev = library_repo::set_favorite(&lib.conn, &id, favorite)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(rev)
}

#[tauri::command]
pub fn update_note(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    note: String,
) -> AppResult<i64> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let rev = library_repo::update_note(&lib.conn, &id, &note)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(rev)
}

#[tauri::command]
pub fn move_to_trash(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> AppResult<usize> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    let count = library_repo::move_to_trash(&mut lib.conn, &ids)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(count)
}

#[tauri::command]
pub fn restore_from_trash(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> AppResult<usize> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    let count = library_repo::restore_from_trash(&mut lib.conn, &ids)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(count)
}

#[tauri::command]
pub fn list_categories(state: State<'_, AppState>) -> AppResult<Vec<CategoryDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::list_categories(&lib.conn)
}

#[tauri::command]
pub fn set_category(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
    category_id: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::set_category(&lib.conn, &screenshot_id, &category_id)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn list_tags(state: State<'_, AppState>) -> AppResult<Vec<TagDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::list_tags(&lib.conn)
}

#[tauri::command]
pub fn add_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
    tag_name: String,
) -> AppResult<TagDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let tag = organization::add_tag_to_screenshot(&lib.conn, &screenshot_id, &tag_name)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(tag)
}

#[tauri::command]
pub fn remove_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
    tag_id: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::remove_tag_from_screenshot(&lib.conn, &screenshot_id, &tag_id)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn list_collections(state: State<'_, AppState>) -> AppResult<Vec<CollectionDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::list_collections(&lib.conn)
}

#[tauri::command]
pub fn create_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> AppResult<CollectionDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let col = organization::create_collection(&lib.conn, &name, description.as_deref().unwrap_or(""))?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(col)
}

#[tauri::command]
pub fn delete_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    collection_id: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::delete_collection(&lib.conn, &collection_id)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn add_to_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    collection_id: String,
    screenshot_ids: Vec<String>,
) -> AppResult<usize> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let n = organization::add_to_collection(&lib.conn, &collection_id, &screenshot_ids)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(n)
}

#[tauri::command]
pub fn list_duplicate_groups(state: State<'_, AppState>) -> AppResult<Vec<DuplicateGroupDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    duplicates::list_duplicate_groups(&lib.conn)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurgeResultDto {
    pub deleted_count: usize,
    pub reclaimed_bytes: i64,
}

#[tauri::command]
pub fn purge_items(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> AppResult<PurgeResultDto> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    let (deleted_count, reclaimed_bytes) =
        library_repo::purge_items(&mut lib.conn, &lib.paths, &ids)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(PurgeResultDto {
        deleted_count,
        reclaimed_bytes,
    })
}

#[tauri::command]
pub fn retry_ocr(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
) -> AppResult<String> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let hash: String = lib.conn.query_row(
        "SELECT blob_hash FROM screenshots WHERE id = ?1",
        rusqlite::params![screenshot_id],
        |r| r.get(0),
    )?;
    let blob_path = lib.paths.blob_abs_path(&hash)?;
    let text = crate::features::ocr::run_local_ocr(&lib.conn, &screenshot_id, &blob_path, "eng")?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(text)
}

#[tauri::command]
pub fn save_text_correction(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
    corrected_text: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::ocr::save_text_correction(&lib.conn, &screenshot_id, &corrected_text)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn rescan_qr(
    app: AppHandle,
    state: State<'_, AppState>,
    screenshot_id: String,
) -> AppResult<Vec<crate::features::library::dto::QrCodeDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let hash: String = lib.conn.query_row(
        "SELECT blob_hash FROM screenshots WHERE id = ?1",
        rusqlite::params![screenshot_id],
        |r| r.get(0),
    )?;
    let blob_path = lib.paths.blob_abs_path(&hash)?;
    let codes = crate::features::qr::decode_and_store_qr(&lib.conn, &screenshot_id, &blob_path)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(codes)
}

#[tauri::command]
pub fn export_screenshot(
    state: State<'_, AppState>,
    screenshot_id: String,
    dest_path: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let hash: String = lib.conn.query_row(
        "SELECT blob_hash FROM screenshots WHERE id = ?1",
        rusqlite::params![screenshot_id],
        |r| r.get(0),
    )?;
    let blob_path = lib.paths.blob_abs_path(&hash)?;
    if !blob_path.exists() {
        return Err(AppError::not_found("Managed image file is missing."));
    }
    let dest = PathBuf::from(dest_path.trim());
    if dest.as_os_str().is_empty() {
        return Err(AppError::invalid_input("Destination path cannot be empty."));
    }
    std::fs::copy(&blob_path, &dest)?;
    Ok(())
}

#[tauri::command]
pub fn export_extracted_text(dest_path: String, content: String) -> AppResult<()> {
    let dest = PathBuf::from(dest_path.trim());
    if dest.as_os_str().is_empty() {
        return Err(AppError::invalid_input("Destination path cannot be empty."));
    }
    std::fs::write(&dest, content)?;
    Ok(())
}

#[tauri::command]
pub fn rebuild_search_index(state: State<'_, AppState>) -> AppResult<usize> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    crate::features::search::rebuild_search_index(&mut lib.conn)
}

#[tauri::command]
pub fn list_watch_folders(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::features::watched_folders::WatchFolderDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::watched_folders::list_watch_folders(&lib.conn)
}

#[tauri::command]
pub fn add_watch_folder(
    state: State<'_, AppState>,
    root_path: String,
    recursive: bool,
) -> AppResult<crate::features::watched_folders::WatchFolderDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::watched_folders::add_watch_folder(&lib.conn, &lib.paths, &root_path, recursive)
}

#[tauri::command]
pub fn remove_watch_folder(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::watched_folders::remove_watch_folder(&lib.conn, &id)
}

#[tauri::command]
pub fn rescan_watch_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<ImportBatchResult> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
    let res = crate::features::watched_folders::rescan_watch_folder(&mut lib.conn, &lib.paths, &id)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(res)
}

#[tauri::command]
pub fn get_storage_usage(
    state: State<'_, AppState>,
) -> AppResult<crate::features::storage::StorageUsageDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::storage::get_storage_usage(&lib.conn, &lib.paths)
}

#[tauri::command]
pub fn clear_thumbnail_cache(state: State<'_, AppState>) -> AppResult<i64> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::storage::clear_thumbnail_cache(&lib.paths)
}

#[tauri::command]
pub fn list_extracted_text_items(
    state: State<'_, AppState>,
    status_filter: Option<String>,
) -> AppResult<Vec<crate::features::ocr::ExtractedTextItemDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::ocr::list_extracted_text_items(&lib.conn, status_filter.as_deref())
}

#[tauri::command]
pub fn list_qr_library_items(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::features::qr::QrLibraryItemDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::qr::list_qr_library_items(&lib.conn)
}

#[tauri::command]
pub fn list_jobs(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> AppResult<Vec<crate::features::jobs::JobDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::jobs::list_jobs(&lib.conn, limit.unwrap_or(50))
}

#[tauri::command]
pub fn retry_job(state: State<'_, AppState>, job_id: String) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::jobs::retry_job(&lib.conn, &job_id)
}

#[tauri::command]
pub fn cancel_job(state: State<'_, AppState>, job_id: String) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    crate::features::jobs::cancel_job(&lib.conn, &job_id)
}

#[tauri::command]
pub fn create_backup(
    state: State<'_, AppState>,
    dest_dir: String,
) -> AppResult<crate::features::backup::BackupResultDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let dest = PathBuf::from(dest_dir.trim());
    crate::features::backup::create_backup(&lib.conn, &lib.id, &lib.paths, &dest)
}

#[tauri::command]
pub fn validate_backup(
    backup_dir: String,
) -> AppResult<crate::features::backup::BackupValidationDto> {
    let (_, dto) = crate::features::backup::validate_backup(&PathBuf::from(backup_dir.trim()))?;
    Ok(dto)
}

#[tauri::command]
pub fn restore_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    backup_dir: String,
    target_dir: String,
) -> AppResult<AppStateDto> {
    let restored_path = crate::features::backup::restore_backup_to_dir(
        &PathBuf::from(backup_dir.trim()),
        &PathBuf::from(target_dir.trim()),
    )?;
    let lib = open_library(&restored_path, false)?;
    let dto = AppStateDto {
        initialized: true,
        library_id: Some(lib.id.clone()),
        library_path: Some(lib.paths.root.to_string_lossy().to_string()),
        suggested_library_path: default_library_path(),
        suggested_screenshots_folder: default_screenshots_folder(),
        schema_version: CURRENT_SCHEMA_VERSION,
        ocr_available: crate::features::ocr::is_tesseract_available(),
    };
    save_bootstrap(&BootstrapConfig {
        library_id: lib.id.clone(),
        library_path: lib.paths.root.to_string_lossy().to_string(),
    })?;
    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    *guard = Some(lib);
    let _ = app.emit("library:changed", &dto.library_id);
    Ok(dto)
}

#[tauri::command]
pub fn import_image_bytes(
    app: AppHandle,
    state: State<'_, AppState>,
    filename: String,
    data_base64: String,
) -> AppResult<ImportBatchResult> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|_| AppError::invalid_input("Invalid clipboard image payload."))?;
    if bytes.is_empty() {
        return Err(AppError::invalid_input("Clipboard image is empty."));
    }
    if bytes.len() as u64 > crate::infrastructure::filesystem::MAX_IMAGE_BYTES {
        return Err(AppError::unsupported_image("Clipboard image exceeds 100 MB limit."));
    }

    let safe_name: String = filename
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
        .collect();
    let final_name = if safe_name.trim().is_empty() {
        "clipboard-screenshot.png".to_string()
    } else {
        safe_name
    };

    let tmp_dir = std::env::temp_dir().join("snapvault-clipboard");
    std::fs::create_dir_all(&tmp_dir)?;
    let tmp_path = tmp_dir.join(format!("{}-{final_name}", uuid::Uuid::new_v4()));
    std::fs::write(&tmp_path, &bytes)?;

    let mut guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;

    let res = imports::import_files(
        &mut lib.conn,
        &lib.paths,
        &[tmp_path.to_string_lossy().to_string()],
        "manual",
    );
    let _ = std::fs::remove_file(&tmp_path);

    let result = res?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(result)
}

#[tauri::command]
pub async fn list_similar_groups(
    state: State<'_, AppState>,
    max_distance: Option<u32>,
) -> AppResult<Vec<crate::features::duplicates::SimilarGroupDto>> {
    let dist = max_distance.unwrap_or(8).min(24);

    // 1. Fetch unhashed blob paths under a short lock and release immediately
    let unhashed: Vec<(String, PathBuf)> = {
        let guard = state
            .active
            .lock()
            .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
        let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
        let mut stmt = lib
            .conn
            .prepare("SELECT hash FROM blobs WHERE state = 'ready' AND phash IS NULL LIMIT 200")?;
        let hashes: Vec<String> = stmt
            .query_map([], |r| r.get(0))?
            .collect::<Result<Vec<_>, _>>()?;
        hashes
            .into_iter()
            .filter_map(|h| lib.paths.blob_abs_path(&h).ok().map(|p| (h, p)))
            .collect()
    };

    // 2. Compute perceptual dHashes on a blocking worker thread OUTSIDE the SQLite lock
    let computed: Vec<(String, String)> = tauri::async_runtime::spawn_blocking(move || {
        let mut out = Vec::new();
        for (hash, path) in unhashed {
            if let Ok(phash) = crate::infrastructure::imaging::compute_dhash(&path) {
                out.push((hash, phash));
            }
        }
        out
    })
    .await
    .map_err(|_| AppError::internal("Perceptual hash worker task failed."))?;

    // 3. Persist computed hashes and group under a fast lock
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    for (hash, phash) in computed {
        let _ = lib.conn.execute(
            "UPDATE blobs SET phash = ?1 WHERE hash = ?2",
            rusqlite::params![phash, hash],
        );
    }
    duplicates::list_similar_groups(&lib.conn, &lib.paths, dist)
}

#[tauri::command]
pub fn list_smart_collections(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::features::organization::SmartCollectionDto>> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::list_smart_collections(&lib.conn)
}

#[tauri::command]
pub fn create_smart_collection(
    state: State<'_, AppState>,
    name: String,
    filter_json: String,
) -> AppResult<crate::features::organization::SmartCollectionDto> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::create_smart_collection(&lib.conn, &name, &filter_json)
}

#[tauri::command]
pub fn delete_smart_collection(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::delete_smart_collection(&lib.conn, &id)
}

pub fn capture_primary_screen_into_library(
    app: &AppHandle,
    state: &AppState,
) -> AppResult<ImportBatchResult> {
    #[cfg(target_os = "windows")]
    {
        let tmp_dir = std::env::temp_dir().join("snapvault-capture");
        std::fs::create_dir_all(&tmp_dir)?;
        let out_path = tmp_dir.join(format!("capture-{}.png", uuid::Uuid::new_v4()));
        let ps_path = out_path.to_string_lossy().replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
             $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \
             $bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height); \
             $g = [System.Drawing.Graphics]::FromImage($bmp); \
             $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); \
             $bmp.Save('{ps_path}', [System.Drawing.Imaging.ImageFormat]::Png); \
             $g.Dispose(); $bmp.Dispose();"
        );
        let status = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &script])
            .status()
            .map_err(|_| AppError::internal("Failed to launch screen capture helper."))?;
        if !status.success() || !out_path.exists() {
            return Err(AppError::internal("Screen capture failed."));
        }

        let mut guard = state
            .active
            .lock()
            .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
        let lib = guard.as_mut().ok_or_else(AppError::library_not_initialized)?;
        let res = imports::import_files(
            &mut lib.conn,
            &lib.paths,
            &[out_path.to_string_lossy().to_string()],
            "manual",
        );
        let _ = std::fs::remove_file(&out_path);
        let result = res?;
        let _ = app.emit("library:changed", &lib.id);
        return Ok(result);
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, state);
        Err(AppError::internal("Direct screen capture is currently implemented for Windows."))
    }
}

#[tauri::command]
pub fn capture_screen(app: AppHandle, state: State<'_, AppState>) -> AppResult<ImportBatchResult> {
    capture_primary_screen_into_library(&app, &state)
}

#[tauri::command]
pub fn start_batch_ocr(app: AppHandle, state: State<'_, AppState>) -> AppResult<usize> {
    crate::features::ocr::batch::start_batch_ocr(app, &state)
}

#[tauri::command]
pub fn cancel_batch_ocr() {
    crate::features::ocr::batch::cancel_batch_ocr();
}

#[tauri::command]
pub fn auto_categorize_all(app: AppHandle, state: State<'_, AppState>) -> AppResult<usize> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let updated = crate::features::organization::classifier::auto_categorize_all(&lib.conn)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(updated)
}

#[tauri::command]
pub fn rename_tag(
    app: AppHandle,
    state: State<'_, AppState>,
    tag_id: String,
    new_name: String,
) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::rename_tag(&lib.conn, &tag_id, &new_name)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn delete_tag(app: AppHandle, state: State<'_, AppState>, tag_id: String) -> AppResult<()> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    organization::delete_tag(&lib.conn, &tag_id)?;
    let _ = app.emit("library:changed", &lib.id);
    Ok(())
}

#[tauri::command]
pub fn get_trash_retention_days(state: State<'_, AppState>) -> AppResult<i64> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let val: Option<String> = lib
        .conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'trash_retention_days'",
            [],
            |r| r.get(0),
        )
        .ok();
    let days = val.and_then(|s| s.parse::<i64>().ok()).unwrap_or(30);
    Ok(days)
}

#[tauri::command]
pub fn set_trash_retention_days(state: State<'_, AppState>, days: i64) -> AppResult<i64> {
    let guard = state
        .active
        .lock()
        .map_err(|_| AppError::internal("Application state lock was poisoned."))?;
    let lib = guard.as_ref().ok_or_else(AppError::library_not_initialized)?;
    let clamped = if days <= 0 { 0 } else { days.clamp(1, 365) };
    lib.conn.execute(
        "INSERT INTO settings (key, value_json, schema_version, updated_at)
         VALUES ('trash_retention_days', ?1, 1, ?2)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at",
        rusqlite::params![clamped.to_string(), crate::infrastructure::database::now_unix_ms()],
    )?;
    Ok(clamped)
}
