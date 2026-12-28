# SnapVault

**Find any screenshot in seconds — completely private and offline on your computer.**

SnapVault turns cluttered folders of screenshots into an organized, searchable personal library. No account, no cloud upload, and no tracking.

## What you can do with SnapVault

- **Automatic import** — Watch your `Pictures\Screenshots` folder, drag & drop images in, press `Ctrl + V` to paste a screenshot, or press **`Ctrl + Shift + S`** to capture your screen instantly. Your original files are never moved or deleted.
- **Instant search** — Search by filename, notes, tags, categories, or the text inside your screenshots (`Ctrl + K`).
- **Text extraction & editing** — Read, copy, export, and edit text found in your screenshots side-by-side with the image.
- **Duplicate cleanup** — Review exact matching copies and similar-looking screenshots side-by-side before moving anything to Trash.
- **QR code reader** — View and copy QR code contents safely without opening links automatically.
- **Organize your way** — Favorites, custom tags, categories, collections, and saved smart views.
- **Built-in editor & redaction** — Highlight, outline, rotate, and permanently black out sensitive info on a safe edited copy.
- **Verified backups** — Save a backup outside your library and restore safely without overwriting your current screenshots.
- **Light, dark, and system themes** — Clean desktop workspace built for speed.

## Privacy first

- Works completely offline after installation.
- No sign-in, no subscription, no analytics or telemetry.
- Originals stay untouched in their original folders.

## For developers

Built with **Tauri 2**, **Rust**, **SQLite (FTS5)**, **React**, **TypeScript**, **Vite**, and **Tailwind CSS**.

```powershell
pnpm install
pnpm tauri dev      # Launch the desktop app locally
pnpm build          # Typecheck and build the frontend
pnpm test           # Run frontend unit tests
cargo test --manifest-path src-tauri/Cargo.toml
pnpm tauri build    # Build Windows .msi and .exe installers
```

For offline text recognition on Windows, install Tesseract (`winget install UB-Mannheim.TesseractOCR`). See [src-tauri/resources/ocr/README.md](src-tauri/resources/ocr/README.md) for details.

## License

[MIT](LICENSE)
