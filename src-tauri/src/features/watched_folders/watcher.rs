//! Background filesystem watcher (`notify`) and non-blocking startup reconciliation.
//!
//! Monitors enabled watch roots outside the managed library folder, skips already
//! imported paths recorded in `import_sources`, and flushes pending files in small
//! 5-file chunks with a brief yield so the SQLite lock never starves UI queries.

use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::app::state::AppState;
use crate::features::imports::import_files;
use crate::features::watched_folders::list_watch_folders;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncProgressPayload {
    active: bool,
    processed: usize,
    total: usize,
    current_file: String,
}

fn is_supported_image(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg" | "webp" | "bmp"))
        .unwrap_or(false)
}

/// Starts a lightweight background watcher thread that monitors configured
/// watched folders for newly created/modified image files, debounces events,
/// and imports them via the managed copy pipeline without touching originals.
pub fn spawn_background_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let Ok(mut watcher): notify::Result<RecommendedWatcher> = notify::recommended_watcher(tx)
        else {
            return;
        };

        let mut registered: Vec<(PathBuf, bool)> = Vec::new();
        let mut last_sync = Instant::now() - Duration::from_secs(60);
        let mut pending: Vec<PathBuf> = Vec::new();
        let mut last_event = Instant::now();
        let mut batch_total: usize = 0;
        let mut batch_processed: usize = 0;

        loop {
            // Periodically reconcile registered watch roots from SQLite
            if last_sync.elapsed() >= Duration::from_secs(10) {
                last_sync = Instant::now();
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(guard) = state.active.lock() {
                        if let Some(lib) = guard.as_ref() {
                            if let Ok(folders) = list_watch_folders(&lib.conn) {
                                let desired: Vec<(PathBuf, bool)> = folders
                                    .into_iter()
                                    .filter(|f| f.enabled)
                                    .map(|f| (PathBuf::from(f.root_path), f.recursive))
                                    .collect();

                                for (old_path, _) in &registered {
                                    if !desired.iter().any(|(p, _)| p == old_path) {
                                        let _ = watcher.unwatch(old_path);
                                    }
                                }
                                for (new_path, recursive) in &desired {
                                    if !registered.iter().any(|(p, _)| p == new_path)
                                        && new_path.is_dir()
                                        && !lib.paths.is_inside_root(new_path)
                                    {
                                        let mode = if *recursive {
                                            RecursiveMode::Recursive
                                        } else {
                                            RecursiveMode::NonRecursive
                                        };
                                        let _ = watcher.watch(new_path, mode);

                                        // Queue unimported files in this folder for chunked background catch-up
                                        let discovered = crate::features::imports::service::collect_image_paths(&[
                                            new_path.to_string_lossy().to_string(),
                                        ]);
                                        for p in discovered {
                                            let ps = p.to_string_lossy().to_string();
                                            let seen: bool = lib
                                                .conn
                                                .query_row(
                                                    "SELECT EXISTS(SELECT 1 FROM import_sources WHERE source_path = ?1 AND outcome IN ('accepted', 'duplicate'))",
                                                    rusqlite::params![ps],
                                                    |r| r.get(0),
                                                )
                                                .unwrap_or(false);
                                            if !seen && !pending.contains(&p) {
                                                pending.push(p);
                                                last_event = Instant::now();
                                            }
                                        }
                                    }
                                }
                                registered = desired;
                            }
                        }
                    }
                }
            }

            // Collect events with short timeout for debouncing
            match rx.recv_timeout(Duration::from_millis(500)) {
                Ok(Ok(event)) => {
                    if matches!(
                        event.kind,
                        EventKind::Create(_) | EventKind::Modify(notify::event::ModifyKind::Data(_))
                    ) {
                        for p in event.paths {
                            if p.is_file() && is_supported_image(&p) && !pending.contains(&p) {
                                pending.push(p);
                                last_event = Instant::now();
                            }
                        }
                    }
                }
                Ok(Err(_)) | Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }

            // Flush debounced batch in tiny chunks (5 files) so UI stays 100% responsive
            if !pending.is_empty() && last_event.elapsed() >= Duration::from_millis(500) {
                if batch_total < batch_processed + pending.len() {
                    batch_total = batch_processed + pending.len();
                }

                let take_n = pending.len().min(5);
                let chunk: Vec<PathBuf> = pending.drain(..take_n).collect();
                let current_file = chunk
                    .last()
                    .and_then(|p| p.file_name())
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_string();
                let batch: Vec<String> = chunk
                    .iter()
                    .map(|p| p.to_string_lossy().to_string())
                    .collect();

                let _ = app.emit(
                    "sync:progress",
                    SyncProgressPayload {
                        active: true,
                        processed: batch_processed,
                        total: batch_total,
                        current_file: current_file.clone(),
                    },
                );

                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut guard) = state.active.lock() {
                        if let Some(lib) = guard.as_mut() {
                            if let Ok(res) =
                                import_files(&mut lib.conn, &lib.paths, &batch, "watched_folder")
                            {
                                if res.accepted > 0 || res.duplicates > 0 {
                                    let _ = app.emit("library:changed", &lib.id);
                                }
                            }
                        }
                    }
                }

                batch_processed += batch.len();

                if pending.is_empty() {
                    let _ = app.emit(
                        "sync:progress",
                        SyncProgressPayload {
                            active: false,
                            processed: batch_total,
                            total: batch_total,
                            current_file: String::new(),
                        },
                    );
                    batch_total = 0;
                    batch_processed = 0;
                } else {
                    let _ = app.emit(
                        "sync:progress",
                        SyncProgressPayload {
                            active: true,
                            processed: batch_processed,
                            total: batch_total,
                            current_file,
                        },
                    );
                    // Yield briefly so interactive UI queries can always grab the DB lock
                    std::thread::sleep(Duration::from_millis(60));
                }
            }
        }
    });
}
