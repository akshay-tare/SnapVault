use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager};

use crate::app::state::AppState;
use crate::features::imports::import_files;
use crate::features::watched_folders::list_watch_folders;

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

            // Flush debounced batch in small chunks so the DB lock is never held long
            if !pending.is_empty() && last_event.elapsed() >= Duration::from_millis(800) {
                let take_n = pending.len().min(20);
                let batch: Vec<String> = pending
                    .drain(..take_n)
                    .map(|p| p.to_string_lossy().to_string())
                    .collect();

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
            }
        }
    });
}
