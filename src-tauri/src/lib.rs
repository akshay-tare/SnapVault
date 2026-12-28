//! SnapVault native core (Tauri 2 + Rust + SQLite/FTS5).
//!
//! Ownership boundaries:
//! - `app/` manages bootstrap configuration and the active library mutex.
//! - `commands/` exposes thin, typed IPC adapters to the React frontend.
//! - `features/` holds domain logic (import, library, search, OCR, QR, backups, etc.).
//! - `infrastructure/` owns SQLite connections/migrations, blob storage, and imaging.

pub mod app;
pub mod commands;
pub mod contracts;
pub mod features;
pub mod infrastructure;

use app::bootstrap::try_open_configured_library;
use app::state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_library = try_open_configured_library();
    let app_state = AppState::new(initial_library);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        use tauri::Manager;
                        if let Some(state) = app.try_state::<AppState>() {
                            let _ = commands::capture_primary_screen_into_library(app, &state);
                        }
                    }
                })
                .build(),
        )
        .manage(app_state)
        .setup(|app| {
            use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
            if let Ok(shortcut) = "Ctrl+Shift+S".parse::<Shortcut>() {
                // Gracefully ignore collision if another app owns Ctrl+Shift+S
                let _ = app.global_shortcut().register(shortcut);
            }
            features::watched_folders::watcher::spawn_background_watcher(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_state,
            commands::initialize_library,
            commands::list_screenshots,
            commands::get_screenshot,
            commands::get_library_counts,
            commands::get_image_data_url,
            commands::start_import,
            commands::set_favorite,
            commands::update_note,
            commands::move_to_trash,
            commands::restore_from_trash,
            commands::list_categories,
            commands::set_category,
            commands::list_tags,
            commands::add_tag,
            commands::remove_tag,
            commands::list_collections,
            commands::create_collection,
            commands::delete_collection,
            commands::add_to_collection,
            commands::list_duplicate_groups,
            commands::purge_items,
            commands::retry_ocr,
            commands::save_text_correction,
            commands::rescan_qr,
            commands::export_screenshot,
            commands::export_extracted_text,
            commands::rebuild_search_index,
            commands::list_watch_folders,
            commands::add_watch_folder,
            commands::remove_watch_folder,
            commands::rescan_watch_folder,
            commands::get_storage_usage,
            commands::clear_thumbnail_cache,
            commands::list_extracted_text_items,
            commands::list_qr_library_items,
            commands::list_jobs,
            commands::retry_job,
            commands::cancel_job,
            commands::create_backup,
            commands::validate_backup,
            commands::restore_backup,
            commands::import_image_bytes,
            commands::list_similar_groups,
            commands::list_smart_collections,
            commands::create_smart_collection,
            commands::delete_smart_collection,
            commands::capture_screen,
            commands::start_batch_ocr,
            commands::cancel_batch_ocr,
            commands::auto_categorize_all,
            commands::rename_tag,
            commands::delete_tag,
            commands::get_trash_retention_days,
            commands::set_trash_retention_days,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SnapVault desktop application");
}
