<div align="center">

<img src="../src-tauri/icons/128x128.png" alt="SnapVault logo" width="72" height="72" />

# SnapVault Developer Guide

### Architecture, internals, IPC contracts, database schema, testing, and release workflow.

*Tauri 2 · Rust · SQLite (FTS5) · React 19 · TypeScript · Vite · Tailwind CSS*

</div>

---

## Table of Contents

1. [Architecture Overview](#-1-architecture-overview)
2. [Non-Negotiable Invariants](#-2-non-negotiable-invariants)
3. [Repository Layout](#-3-repository-layout)
4. [Prerequisites & Local Setup](#-4-prerequisites--local-setup)
5. [Database Schema & Migrations](#-5-database-schema--migrations)
6. [IPC Commands & Events](#-6-ipc-commands--events)
7. [Concurrency & Lock-Free Workers](#-7-concurrency--lock-free-workers)
8. [Import, Storage & Recovery Pipeline](#-8-import-storage--recovery-pipeline)
9. [OCR, QR, Search & Auto-Categorization](#-9-ocr-qr-search--auto-categorization)
10. [Security & Privacy Boundaries](#-10-security--privacy-boundaries)
11. [Testing & Benchmarks](#-11-testing--benchmarks)
12. [CI/CD & Multi-Platform Releases](#-12-cicd--multi-platform-releases)
13. [Contributing Conventions](#-13-contributing-conventions)

---

## 1. Architecture Overview

SnapVault is a **single-repository, standalone offline desktop application**. There is no backend server, account system, telemetry service, or cloud API.

```mermaid
flowchart LR
  UI["React + TypeScript UI<br/>(src/app, src/features)"]
  IPC["Typed IPC Bridge<br/>(src/shared/ipc/client.ts)"]
  CMD["Tauri Commands<br/>(src-tauri/src/commands)"]
  SVC["Domain Services & Workers<br/>(src-tauri/src/features)"]
  INF["Infrastructure<br/>(SQLite/FTS5, Blob Store, Imaging)"]
  FS["Managed Library Folder<br/>(library.sqlite, blobs/, thumbnails/)"]

  UI --> IPC --> CMD --> SVC --> INF --> FS
  SVC -. "post-commit events<br/>(library:changed, sync:progress, ocr:progress)" .-> UI
```

| Layer | Owns | Must NOT do |
| :--- | :--- | :--- |
| **React (`src/`)** | Presentation, navigation, transient UI state, user intent | Raw SQL, direct filesystem access, raw `invoke` outside `client.ts` |
| **IPC (`shared/ipc/`, `commands/`)** | Input validation, typed DTO serialization, error mapping | Complex business rules, holding DB mutex across slow I/O |
| **Features (`src-tauri/src/features/`)** | Domain invariants, import pipeline, OCR/QR, classification, backups | Window chrome, UI state |
| **Infrastructure (`src-tauri/src/infrastructure/`)** | SQLite connection, migrations, content-addressed blob store, image decoding | Depend on UI or command adapters |

---

## 2. Non-Negotiable Invariants

1. **Originals are sacred** — Managed copy is the default storage mode. Source files outside the library are never modified, moved, or deleted.
2. **Single raw IPC boundary** — Only [`src/shared/ipc/client.ts`](../src/shared/ipc/client.ts) may import `invoke` from `@tauri-apps/api/core`.
3. **No HTML injection** — OCR text and QR payloads are always rendered as plain text (zero `dangerouslySetInnerHTML`).
4. **Append-only migrations** — Released SQL files in `src-tauri/migrations/` are immutable; always add a new numbered migration.
5. **No secrets or user data in Git** — Never commit screenshots, SQLite databases, OCR/QR payloads, signing keys, or private docs (`References/` is gitignored).
6. **Offline-first** — Every core workflow must function with no network access.

---

## 3. Repository Layout

```text
SnapVault/
├── .github/workflows/
│   ├── ci.yml                     # Push/PR checks (concurrency-cancelled)
│   └── release.yml                # Tag v* / manual all-platform installer build
├── docs/
│   ├── USER_GUIDE.md              # Consumer-facing documentation
│   └── DEVELOPER_GUIDE.md         # This guide
├── src/                           # React 19 + TypeScript + Tailwind frontend
│   ├── app/
│   │   ├── App.tsx                # App shell, navigation, shortcuts, events, modals
│   │   └── store/store.ts         # Redux Toolkit UI state slice
│   ├── features/
│   │   ├── onboarding/            # Library location & default Screenshots folder opt-in
│   │   ├── library/               # Grid, List, Timeline, pagination, multi-select
│   │   ├── screenshot-detail/     # Inspector tabs (Details/Text/QR) & Canvas editor
│   │   ├── organization/          # Categories (+ Auto-sort), Tags, Collections, Smart views
│   │   ├── duplicates/            # Exact (SHA-256) & Similar (dHash) review + batch ops
│   │   ├── extracted-text/        # Two-pane OCR workspace, Scan all text, fullscreen reader
│   │   ├── qr-codes/              # Safe two-pane QR reader + URL confirmation dialog
│   │   └── settings/              # Theme, watched folders, storage, backups, jobs, retention
│   └── shared/
│       ├── components/            # ConfirmDialog, LogoMark, ScreenshotImage (lazy)
│       ├── ipc/                   # client.ts (sole invoke boundary) & types.ts
│       ├── lib/format.ts          # Date/size formatting helpers + unit tests
│       └── styles/                # Semantic light/dark CSS tokens & globals
└── src-tauri/                     # Tauri 2 + Rust native core
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/main.json     # Minimal window permissions
    ├── migrations/                # 0001..0006 append-only SQLite migrations
    ├── resources/ocr/README.md    # Offline Tesseract setup notes
    ├── tests/
    │   ├── core_workflow.rs       # End-to-end Rust integration tests
    │   └── search_benchmark.rs    # 100k-record FTS5 P95 latency benchmark (#[ignore])
    └── src/
        ├── main.rs                # Thin executable entry point
        ├── lib.rs                 # Builder, plugins, global hotkey, watcher startup
        ├── app/                   # Bootstrap config & AppState mutex
        ├── commands/mod.rs        # Thin Tauri IPC command adapters
        ├── contracts/             # Structured AppError & ErrorCode
        ├── features/              # backup, duplicates, imports, jobs, library,
        │                          # ocr (+ batch worker), organization (+ classifier),
        │                          # qr, search, storage, watched_folders (+ watcher)
        └── infrastructure/        # SQLite connection/migrations, paths/blob_store, imaging
```

---

## 4. Prerequisites & Local Setup

| Tool | Version | Notes |
| :--- | :--- | :--- |
| **Node.js** | 22+ | Required for Vite, TypeScript, Vitest |
| **pnpm** | 10+ | Locked via `pnpm-lock.yaml` |
| **Rust (stable)** | 1.85+ | `rustc` and `cargo` |
| **WebView2** | Built-in on Windows 11 | Required by Tauri on Windows |
| **Tesseract OCR** *(optional)* | 5.x | `winget install UB-Mannheim.TesseractOCR` |

### Common Commands

```powershell
pnpm install                                    # Install frontend dependencies
pnpm tauri dev                                  # Run Vite + native Tauri window
pnpm typecheck                                  # Strict TypeScript check
pnpm build                                      # Typecheck + Vite production bundle
pnpm test                                       # Run Vitest unit tests
cargo test --manifest-path src-tauri/Cargo.toml # Run Rust integration tests
pnpm tauri build                                # Build release installers for current OS
```

---

## 5. Database Schema & Migrations

SQLite runs with `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL`, and a 5 s busy timeout.

| Migration | Schema Additions |
| :--- | :--- |
| `0001_initial_library.sql` | `library_meta`, `blobs` (SHA-256 PK), `screenshots` (+ live/favorite/blob indexes) |
| `0002_organization.sql` | `categories` (13 seeded defaults), `screenshot_categories`, `tags`, `screenshot_tags`, `collections`, `collection_items` |
| `0003_processing.sql` | `ocr_results`, `text_corrections`, `qr_codes`, `jobs` (durable queue) |
| `0004_search_index.sql` | `screenshot_search_map`, `screenshot_search` (`FTS5` `unicode61` virtual table) |
| `0005_settings_and_imports.sql` | `settings`, `watched_folders`, `import_batches`, `import_sources` |
| `0006_m4_features.sql` | `blobs.phash` (indexed 64-bit dHash), `smart_collections` |

> **Current schema version:** `6` (`CURRENT_SCHEMA_VERSION` in `src-tauri/src/infrastructure/database/migrations.rs`).

### Runtime Data Layout (Outside Git)
- `<OS app config>/SnapVault/bootstrap.json` — Active library ID & path.
- `<selected library>/library.json` — Format version & library ID.
- `<selected library>/database/library.sqlite` (+ `-wal` / `-shm`).
- `<selected library>/blobs/ab/cd/<sha256>` — Immutable content-addressed originals.
- `<selected library>/thumbnails/v1/ab/<sha256>_512.webp` — Rebuildable WebP thumbnails.
- `<selected library>/staging/` — Same-volume atomic import staging.

---

## 6. IPC Commands & Events

All commands are registered in [`src-tauri/src/lib.rs`](../src-tauri/src/lib.rs) and wrapped in [`src/shared/ipc/client.ts`](../src/shared/ipc/client.ts).

| Domain | Commands |
| :--- | :--- |
| **App / Library** | `get_app_state`, `initialize_library`, `list_screenshots`, `get_screenshot`, `get_library_counts`, `get_image_data_url` *(async)*, `set_favorite`, `update_note`, `move_to_trash`, `restore_from_trash`, `purge_items` |
| **Import / Capture** | `start_import`, `import_image_bytes`, `capture_screen`, `list_watch_folders`, `add_watch_folder`, `remove_watch_folder`, `rescan_watch_folder` |
| **Organization** | `list_categories`, `set_category`, `auto_categorize_all`, `list_tags`, `add_tag`, `remove_tag`, `rename_tag`, `delete_tag`, `list_collections`, `create_collection`, `delete_collection`, `add_to_collection`, `list_smart_collections`, `create_smart_collection`, `delete_smart_collection` |
| **Duplicates** | `list_duplicate_groups`, `list_similar_groups` *(async)* |
| **Text / QR / Search** | `list_extracted_text_items`, `retry_ocr`, `start_batch_ocr`, `cancel_batch_ocr`, `save_text_correction`, `list_qr_library_items`, `rescan_qr`, `rebuild_search_index` |
| **Export / Storage / Jobs** | `export_screenshot`, `export_extracted_text`, `get_storage_usage`, `clear_thumbnail_cache`, `get_trash_retention_days`, `set_trash_retention_days`, `list_jobs`, `retry_job`, `cancel_job` |
| **Backup** | `create_backup`, `validate_backup`, `restore_backup` |

### Native → UI Events
| Event | Payload | Purpose |
| :--- | :--- | :--- |
| `library:changed` | `libraryId: string` | Triggers query refresh after committed changes |
| `sync:progress` | `{ active, processed, total, currentFile }` | Drives the live bottom sync status bar |
| `ocr:progress` | `{ active, processed, total, succeeded, failed, currentFile, cancelled }` | Drives the batch OCR progress banner & bottom status bar |

---

## 7. Concurrency & Lock-Free Workers

To keep the desktop UI responsive even with hundreds/thousands of high-resolution screenshots:

- **`get_image_data_url` (async)** — Locks `AppState` only for the SQLite path lookup, drops the mutex immediately, and runs disk I/O + image decode + WebP encoding + base64 on `tauri::async_runtime::spawn_blocking`. Thumbnail temp files use unique UUID suffixes to prevent rename races.
- **`ScreenshotImage.tsx`** — Uses `IntersectionObserver` (`rootMargin: "240px"`) so only visible screenshots request thumbnails.
- **`list_similar_groups` (async)** — Computes missing 64-bit perceptual dHash values on a blocking worker thread outside the SQLite lock, then persists them in a short write transaction.
- **Background watcher (`watcher.rs`)** — Uses `notify` + startup reconciliation in **5-file chunks** with a 60 ms yield between chunks so interactive queries never starve.
- **Batch OCR worker (`ocr/batch.rs`)** — Runs `tesseract` subprocesses completely outside the SQLite lock, controlled by `AtomicBool` flags (`BATCH_RUNNING`, `BATCH_CANCEL`).

---

## 8. Import, Storage & Recovery Pipeline

1. **Validate** actual image signature and resource caps (`MAX_IMAGE_BYTES = 100 MB`, `MAX_DIMENSION_PX = 16,384`, `MAX_PIXELS = 40 MP`).
2. **Stage & hash** — Stream-copy into `staging/<uuid>.part` while computing full SHA-256 (`flush` + `sync_all`). Never modifies the source file.
3. **Commit blob** — Promote atomically into `blobs/ab/cd/<sha256>` (deduplicating automatically if the exact blob already exists).
4. **Commit DB transaction** — Insert `blobs`, `screenshots`, default `screenshot_categories`, `ocr_results`, and `import_sources`.
5. **Post-commit** — Enqueue durable `jobs` rows, sync `screenshot_search` FTS5 index, emit `library:changed`.
6. **Reference-counted purge** — `purge_items` deletes the `screenshots` row first, checks remaining references to `blob_hash`, and unlinks the managed blob + thumbnail only when zero references survive.
7. **Consistent backups** — Uses SQLite `VACUUM INTO` for a WAL-safe snapshot, writes `manifest.json` with SHA-256 hashes for every entry, validates before restore, and requires an empty target directory.

---

## 9. OCR, QR, Search & Auto-Categorization

- **OCR (`features/ocr/`)** — `resolve_tesseract_command()` checks bundled paths (`resources/ocr/tesseract.exe`) first, then `PATH`, then standard Windows install locations (`C:\Program Files\Tesseract-OCR\tesseract.exe`). User corrections live in `text_corrections` and never overwrite `ocr_results.raw_text`.
- **QR (`features/qr/`)** — Pure-Rust `rxing` decoder (`detect_multiple_in_file`). Classifies `url`, `text`, and `unknown` payloads; never executes decoded payloads.
- **Search (`features/search/`)** — `build_safe_fts_query()` strips unsafe FTS syntax and converts plain words into quoted prefix terms joined by `AND` before binding to `screenshot_search MATCH ?`.
- **Auto-categorization (`features/organization/classifier.rs`)** — Deterministic keyword rules evaluate filename, raw OCR text, corrected text, notes, and QR presence. Skips rows where `assignment_type = 'manual'`.

---

## 10. Security & Privacy Boundaries

- Minimal Tauri capabilities in [`src-tauri/capabilities/main.json`](../src-tauri/capabilities/main.json) (`core:default`, `dialog:allow-open`, `dialog:allow-save`, `global-shortcut:allow-register`, `global-shortcut:allow-unregister`).
- Restrictive CSP in [`src-tauri/tauri.conf.json`](../src-tauri/tauri.conf.json) — local assets and scoped image data URLs only.
- Global shortcut registration (`Ctrl+Shift+S`) ignores collisions gracefully without crashing.
- Path confinement checks (`LibraryPaths::is_inside_root`) prevent importing, watching, or backing up into the active managed library root.
- **P0 encryption status:** Libraries are stored unencrypted in the user's chosen local OS folder. Never claim application-level encryption until an approved vault design and security review are completed.

---

## 11. Testing & Benchmarks

```powershell
# Frontend unit tests
pnpm test

# Rust integration tests (migrations, import, duplicates, trash, purge, backup/restore)
cargo test --manifest-path src-tauri/Cargo.toml

# 100,000-record FTS5 latency benchmark (ignored in normal CI)
cargo test --manifest-path src-tauri/Cargo.toml --test search_benchmark -- --ignored --nocapture
```

Measured reference result (debug build, Windows x64):
- **100,000 records inserted:** `3.09 s`
- **FTS5 `MATCH` query (`"invoice"* AND "6500"*`, 101 hits):** **`P95 = 0.15 ms`** (budget: `< 200 ms`)

---

## 12. CI/CD & Multi-Platform Releases

- **[`.github/workflows/ci.yml`](../.github/workflows/ci.yml)** — Runs on every push/PR to `main` (`typecheck`, `vitest`, `build`, `cargo test`). Uses `concurrency: cancel-in-progress: true` so superseded runs stop automatically.
- **[`.github/workflows/release.yml`](../.github/workflows/release.yml)** — Triggers **only on `v*` tags or manual `workflow_dispatch`**. Builds native installers for **Windows (x64)**, **macOS (Apple Silicon)**, **macOS (Intel)**, and **Linux (x64)**, uploads them to a draft GitHub Release, and cancels superseded release queues.

To trigger a release build:
```powershell
git tag v0.1.0
git push origin v0.1.0
```

---

## 13. Contributing Conventions

- **Feature-first** directories on both sides (`kebab-case` in `src/features/`, `snake_case` in `src-tauri/src/features/`).
- **Strict TypeScript** — avoid `any` and unchecked casts.
- **Explicit Rust errors** — return `AppResult<T>` (`AppError` with `ErrorCode` and safe messages); avoid `unwrap()` on recoverable I/O or user input.
- **Consumer-friendly UI copy** — keep developer jargon out of user-facing strings (see [User Guide](USER_GUIDE.md)).
- Keep commits focused and verify `pnpm build`, `pnpm test`, and `cargo test` pass before pushing.

---

<div align="center">

[← Back to SnapVault README](../README.md) · [User Guide](USER_GUIDE.md)

</div>
