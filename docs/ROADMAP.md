# SnapVault Roadmap & Progress

A living tracker of what has shipped, what is currently in maintenance, and what is planned next for **SnapVault**.

> **Current Release:** [`v0.1.0`](https://github.com/akshay-tare/SnapVault/releases/tag/v0.1.0) · **Website:** [akshay-tare.github.io/SnapVault](https://akshay-tare.github.io/SnapVault/) · **Updated:** December 28, 2026

---

## ✅ Completed (`v0.1.0`)

### Core Architecture & Platform
- [x] Standalone desktop app: **React 19 + TypeScript + Vite + Tailwind + Redux Toolkit** and **Tauri 2 + Rust + SQLite (FTS5)**
- [x] Feature-first organization on frontend (`src/features/*`) and backend (`src-tauri/src/features/*`)
- [x] Single typed IPC boundary (`src/shared/ipc/client.ts`)
- [x] Append-only SQLite migrations (`0001`–`0006`)
- [x] Light, Dark, and System themes with accessible confirmation dialogs (`ConfirmDialog`)
- [x] Published release builds for **Windows (x64)** (`.exe` with bundled offline OCR + `.msi`), **macOS (Apple Silicon)** (`.dmg`), and **Linux (x64)** (`.AppImage`, `.deb`, `.rpm`)

### Import, Watching & Capture
- [x] Managed-copy import mode (local originals are never silently modified, moved, or deleted)
- [x] Automatic folder watching with non-blocking startup reconciliation and live chunked sync bar
- [x] Default OS screenshot folder suggestion during onboarding and Settings
- [x] Direct screen capture (`Ctrl+Shift+S`), clipboard paste (`Ctrl+V`), and drag-and-drop import

### Offline OCR & Instant Search
- [x] Bundled offline **Tesseract OCR** on Windows (`scripts/prepare-ocr-windows.ps1`)
- [x] Non-blocking batch **Scan all text** worker with live progress bar and Stop control
- [x] Two-pane **Extracted text** workspace with side-by-side preview, full-screen image modal, full-screen raw text modal, and editable corrections that preserve raw OCR
- [x] Instant `Ctrl+K` FTS5 search (**0.15 ms** benchmarked on 100,000+ records)
- [x] Numbered pagination and lazy-loaded thumbnails

### Organization, Duplicates, QR & Editor
- [x] 13 auto-sorting categories (preserving manual overrides)
- [x] Inline tag rename/delete, favorites, collections, smart collections, and date-range filters
- [x] Exact (SHA-256) and similar-image (dHash) duplicate review with batch Tag / Group / Trash
- [x] Platform-native multi-select (`Ctrl`/`Cmd`, `Shift`, `Ctrl+A`, `Esc`)
- [x] Safe Trash with undo toast and configurable retention (default 30 days)
- [x] Multi-QR code decoding with explicit confirmation before opening `http(s)` links
- [x] Non-destructive editor with crop, annotations, and opaque redaction saved as separate copies
- [x] Verified local backup and staged restore with integrity checksums

### Docs, Testing, Governance & Website
- [x] [README.md](../README.md) with `v0.1.0` download table, [USER_GUIDE.md](USER_GUIDE.md), [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md)
- [x] Structured module doc headers across 34 core Rust & TypeScript files
- [x] Comprehensive tests: `vitest` (4 files, 11/11 passing), `cargo test` (14/14 passing), 100k FTS5 benchmark
- [x] Open-source governance: MIT `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, PR template, `FUNDING.yml`, grouped weekly `dependabot.yml`, `main` branch protection
- [x] Release-only all-platform CI workflow with cancellation of superseded runs
- [x] GitHub Pages landing page (`site/index.html`) with real cropped thumbnails, cross-platform copy, `privacy.html`, `terms.html`, `sitemap.xml`, `robots.txt`, Google Search Console verification, and 1280×640 social preview image

---

## 🔄 In Progress / Next Patch (`v0.1.1`)

- [x] Fix all 6 Dependabot security alerts locally (`vitest` upgraded to `4.1.12`, clearing `@vitest/mocker` & `tinypool`) — *ready to push*
- [ ] Push `vitest@4.1.12` security fix to `main` and confirm Dependabot alerts clear on GitHub
- [ ] Build & ship **macOS (Intel)** `.dmg` in next release *(already configured to cross-compile on `macos-latest` in `.github/workflows/release.yml`)*

---

## 🗺️ Planned Next (P1)

- [ ] **Optional Encrypted Vault** (covers DB, WAL/SHM, images, thumbnails, indexes, edits, and backups with lock UX & recovery policy)
- [ ] **Linked-folder storage mode** (index files in place without copying bytes into the managed folder)
- [ ] **Additional OCR languages** (language packs + picker in onboarding & Settings)
- [ ] **In-image highlighted text matches** (OCR bounding boxes)
- [ ] **Additional barcode formats** beyond standard QR codes
- [ ] **Batch export** selected screenshots (including ZIP archive)
- [ ] **Custom keyboard shortcut settings** (user-configurable hotkeys)
- [ ] **Code-signed installers** for Windows & macOS

---

## 🔮 Future Ideas (P2 — Optional Local AI)

- [ ] **On-device semantic search** (search by meaning with local embeddings / ONNX-compatible runtime)
- [ ] **On-device visual tagging & category suggestions**
- [ ] **Automatic receipt totals & invoice fields** extraction
- [ ] **Natural-language date queries** (e.g., “last week”)

---

## 📚 Quick Links

- [Latest Release (`v0.1.0`)](https://github.com/akshay-tare/SnapVault/releases/tag/v0.1.0)
- [Landing Page](https://akshay-tare.github.io/SnapVault/)
- [User Guide](USER_GUIDE.md)
- [Developer Guide](DEVELOPER_GUIDE.md)
- [Privacy Policy](https://akshay-tare.github.io/SnapVault/privacy.html)
- [Terms of Use](https://akshay-tare.github.io/SnapVault/terms.html)
