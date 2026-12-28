## Summary

<!-- Briefly describe what this PR changes and why. -->

## Checklist

- [ ] Changes stay strictly offline-first (no telemetry, accounts, or cloud calls)
- [ ] Raw Tauri `invoke` is only used inside `src/shared/ipc/client.ts`
- [ ] No user screenshots, SQLite DBs, binaries, or secrets committed
- [ ] `pnpm typecheck`, `pnpm test`, and `pnpm build` pass
- [ ] `cargo test --manifest-path src-tauri/Cargo.toml` passes
