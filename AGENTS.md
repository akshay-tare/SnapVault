# AGENTS.md — SnapVault Engineering Rules

1. Read canonical PRD (`References/SNAPVAULT_PRODUCT_REQUIREMENTS_V1.docx`), Project Structure (`References/SNAPVAULT_PROJECT_STRUCTURE_V1.md`), Engineering Spec (`References/SNAPVAULT_DEVELOPER_ENGINEERING_SPECIFICATION_V1.docx`), and UI/UX Design Spec (`References/UI/SNAPVAULT_UI_UX_DESIGN_SPECIFICATION_V1.docx`) before making architectural changes.
2. Standalone desktop application: React + TypeScript + Vite + Tailwind + Redux Toolkit/RTK Query (`src/`) and Tauri 2 + Rust + SQLite/FTS5 (`src-tauri/`). No backend server, account system, or cloud OCR.
3. Feature-first organization on both frontend (`src/features/*`) and backend (`src-tauri/src/features/*`). Avoid circular imports and dumping-ground utility folders.
4. Rust owns filesystem access, persistence, validation, processing, and all destructive actions. React is presentation only. Only `src/shared/ipc/client.ts` may call raw Tauri `invoke`.
5. Local originals are never silently modified, moved, or deleted. Managed copy is the default storage mode.
6. Migrations in `src-tauri/migrations/` are append-only once released.
7. Never commit user screenshots, SQLite databases, OCR/QR payloads, private keys, or credentials.
8. Prefer real implementations with explicit loading, empty, error, and partial states. Never ship fake counts or dead P1/P2 controls presented as working features.
