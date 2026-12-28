# SnapVault

Local-first, privacy-first desktop screenshot library built with **Tauri 2**, **Rust**, **SQLite (FTS5)**, **React**, **TypeScript**, **Vite**, **Tailwind CSS**, and **Redux Toolkit / RTK Query**.

## Architecture

- `src/` — Feature-first React/TypeScript UI
  - `src/app/` — App shell, router, Redux store, providers
  - `src/features/` — Domain slices (`onboarding`, `library`, `screenshot-detail`, `search`, `imports`, `organization`, `duplicates`, `extracted-text`, `qr-codes`, `trash`, `storage`, `settings`, `jobs`)
  - `src/shared/` — Design tokens, UI primitives, typed IPC bridge
- `src-tauri/` — Tauri 2 + Rust native core
  - `migrations/` — Versioned SQLite schema migrations (with FTS5)
  - `src/commands/` — Thin Tauri IPC adapters
  - `src/features/` — Domain services & SQLite repositories
  - `src/infrastructure/` — Database, filesystem/blob store, imaging, hashing, platform helpers

## Prerequisites

- Node.js 22+ and `pnpm`
- Rust stable toolchain (`rustc`, `cargo`)
- Windows WebView2 (included on Windows 11)
- Optional for local OCR: Tesseract CLI / bundled OCR resources

## Common Commands

```powershell
pnpm install
pnpm dev          # Run Vite frontend dev server
pnpm typecheck    # TypeScript strict check
pnpm test         # Vitest unit/component tests
pnpm tauri dev    # Launch native Tauri desktop app
cargo test --manifest-path src-tauri/Cargo.toml
```

## Reference Specifications

See `References/` for the PRD, Engineering Specification, Project Structure blueprint, and UI/UX Design Specification.
