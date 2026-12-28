# Contributing to SnapVault

Thank you for helping make **SnapVault** better!

## How to contribute

1. **Fork** the repository and create a branch from `main` (e.g. `feat/smart-filters` or `fix/thumbnail-race`).
2. Keep changes focused and feature-first (`src/features/*` and `src-tauri/src/features/*`).
3. Run checks before opening a pull request:
   ```powershell
   pnpm typecheck
   pnpm test
   pnpm build
   cargo test --manifest-path src-tauri/Cargo.toml
   ```
4. Open a **Pull Request** against `main`. CI must pass before merging.

## Engineering rules

- Keep SnapVault **100% offline-first** — never add mandatory accounts, telemetry, or cloud APIs.
- Only `src/shared/ipc/client.ts` may call raw Tauri `invoke`.
- Never modify released SQL migrations in `src-tauri/migrations/`; add a new numbered migration instead.
- Never commit user screenshots, SQLite databases, OCR/QR payloads, binaries, or private keys.
- Use clear, everyday consumer language in user-facing UI strings.

See the [Developer Guide](docs/DEVELOPER_GUIDE.md) for architecture details.
