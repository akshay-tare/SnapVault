<div align="center">

<img src="src-tauri/icons/128x128.png" alt="SnapVault logo" width="84" height="84" />

# SnapVault

### Find any screenshot in seconds by the text **inside** it — 100% private and offline.

SnapVault uses **built-in offline text recognition (OCR)** to turn your cluttered screenshot folders into a fast, searchable personal library. Search error messages, receipts, code, notes, and chats — even when the filename is just `Screenshot (482).png`.  
**No account. No cloud upload. No tracking.**

<p>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-345CF4?style=flat-square" />
  <img alt="OCR" src="https://img.shields.io/badge/OCR-100%25_offline-7C3AED?style=flat-square" />
  <img alt="Privacy" src="https://img.shields.io/badge/privacy-zero_cloud-166534?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-475569?style=flat-square" />
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.0-345CF4?style=flat-square" />
  <a href="https://buymeacoffee.com/akshaytare"><img alt="Buy Me a Coffee" src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-FFDD00?style=flat-square&logo=buymeacoffee&logoColor=000000" /></a>
</p>

[Download](#-download) · [Website](https://akshay-tare.github.io/SnapVault/) · [User Guide](docs/USER_GUIDE.md) · [Developer Guide](docs/DEVELOPER_GUIDE.md) · [Roadmap](docs/ROADMAP.md) · [Features](#-features) · [Shortcuts](#-keyboard-shortcuts) · [Privacy](#-privacy-by-design) · [Build from Source](#-for-developers)

</div>

---

## ⬇️ Download

Grab the latest release (**v0.1.0**) for your computer — 100% free and offline.

| Platform | Architecture | Recommended | Alternative |
| :--- | :--- | :--- | :--- |
| **Windows** | 64-bit (`x64`) | [⬇️ **SnapVault-Setup.exe**](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault_0.1.0_x64-setup.exe) *(includes offline OCR)* | [`.msi` installer](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault_0.1.0_x64_en-US.msi) |
| **macOS** | Apple Silicon (`M1–M4`) | [⬇️ **SnapVault-arm64.dmg**](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault_0.1.0_aarch64.dmg) | — |
| **Linux** | 64-bit (`x64`) | [⬇️ **SnapVault.AppImage**](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault_0.1.0_amd64.AppImage) | [`.deb`](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault_0.1.0_amd64.deb) · [`.rpm`](https://github.com/akshay-tare/SnapVault/releases/download/v0.1.0/SnapVault-0.1.0-1.x86_64.rpm) |

> See all releases and install notes on the **[GitHub Releases page →](https://github.com/akshay-tare/SnapVault/releases/tag/v0.1.0)** *(macOS Intel builds are coming in a follow-up release).*

---

> 📖 **New to SnapVault?** Check out the complete **[User Guide →](docs/USER_GUIDE.md)** for step-by-step walkthroughs, or read the **[Developer Guide →](docs/DEVELOPER_GUIDE.md)** for architecture and internals.

---

## ✨ Why SnapVault

Screenshots pile up fast — receipts, error messages, designs, notes, QR codes, and chats — usually named something useless like `Screenshot (482).png`.

**SnapVault** gives every screenshot a permanent, searchable home right on your computer so you can find what you saw in seconds, without ever uploading your personal images to the internet.

---

## 🔥 Superpower: Offline OCR (Text Inside Screenshots)

Most screenshot apps only search filenames. **SnapVault reads the actual words inside your screenshots — completely offline on your computer.**

- **One-click `Scan all text`** — Extract text from hundreds of screenshots in the background with a live progress bar and pause/stop control.
- **Side-by-side workspace** — View your screenshot next to the detected text, edit typos (while keeping the original safe), copy with one click, or export to `.txt`.
- **Full-screen reader** — Expand either the screenshot or its detected text to full screen for effortless reading.
- **Instant search & auto-sorting** — Every scanned word is indexed immediately for `Ctrl + K` search and automatic sorting into **Receipts**, **Errors**, **Code**, **Charts**, and more.

---

## 🚀 Features

| | Feature | What it does for you |
| :-: | :--- | :--- |
| ⚡ | **Instant Search** | Press **`Ctrl + K`** to search filenames, notes, tags, categories, and even text inside your screenshots. |
| 📥 | **Effortless Import** | Auto-watch your `Pictures\Screenshots` folder, drag & drop files in, paste with **`Ctrl + V`**, or capture your screen with **`Ctrl + Shift + S`**. |
| 📝 | **Side-by-Side Text Reader** | Scan text from a single screenshot or your entire library in the background. Read, copy, export to `.txt`, or edit detected text without losing the original. |
| 🧹 | **Smart Duplicate Cleanup** | Spot exact matching copies and similar-looking screenshots side-by-side before moving anything to Trash. |
| 📱 | **Safe QR Code Reader** | View and copy QR code contents without links, payments, or actions ever running automatically. |
| 🗂️ | **Organize Your Way** | Group screenshots with Favorites, Tags, Categories, Collections, Timeline view, and Saved Smart Views. |
| 🖍️ | **Edit & Redact** | Highlight, outline, rotate, and permanently black out sensitive details on a safe edited copy. |
| 🛡️ | **Verified Backups** | Save a verified backup copy outside your library and restore into a new folder without risking your current library. |
| 🌓 | **Made for Comfort** | Clean Light, Dark, and System themes with smooth pagination and fast scrolling for large libraries. |

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + K`** | Focus global search |
| **`Ctrl + Shift + S`** | Capture your screen directly into SnapVault |
| **`Ctrl + V`** | Paste a screenshot from your clipboard |
| **`Ctrl + Click`** / **`Cmd + Click`** | Select or deselect multiple screenshots |
| **`Shift + Click`** | Select a range of screenshots |
| **`Ctrl + A`** / **`Cmd + A`** | Select all visible screenshots |
| **`←`** / **`→`** | Move between screenshots in full-screen preview |
| **`Esc`** | Close preview, dialog, or clear selection |

---

## 🔒 Privacy by Design

- **100% offline** — SnapVault works without an internet connection after installation.
- **No accounts or subscriptions** — No sign-in walls, no upsells, no telemetry.
- **Originals stay safe** — Importing copies your screenshots into your chosen library folder without moving or deleting the originals.
- **Trash before delete** — Removed screenshots go to Trash first, and permanent deletion always asks for confirmation.
- **Honest about protection** — SnapVault does not password-protect your library folder yet. For extra security, turn on your computer's built-in drive encryption (BitLocker on Windows, FileVault on macOS, or full-disk encryption on Linux).
- **Legal** — Read the [Privacy Policy](https://akshay-tare.github.io/SnapVault/privacy.html) and [Terms of Use](https://akshay-tare.github.io/SnapVault/terms.html).

---

## 🛠️ For Developers

<details>
<summary><strong>Click to view tech stack & build commands</strong></summary>

<br />

SnapVault is a standalone desktop app built with **Tauri 2**, **Rust**, **SQLite (FTS5)**, **React**, **TypeScript**, **Vite**, and **Tailwind CSS**.

```powershell
# Install dependencies
pnpm install

# Launch desktop app in dev mode
pnpm tauri dev

# Typecheck, build frontend, and run tests
pnpm build
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml

# Build Windows installers (.msi and .exe)
pnpm tauri build
```

For local offline text recognition on Windows, install Tesseract and optionally stage it for bundling:

```powershell
winget install UB-Mannheim.TesseractOCR
powershell -ExecutionPolicy Bypass -File scripts/prepare-ocr-windows.ps1
```

See [src-tauri/resources/ocr/README.md](src-tauri/resources/ocr/README.md) for details.

</details>

---

<div align="center">

[Website](https://akshay-tare.github.io/SnapVault/) · [Privacy Policy](https://akshay-tare.github.io/SnapVault/privacy.html) · [Terms of Use](https://akshay-tare.github.io/SnapVault/terms.html) · [MIT License](LICENSE)  
Built with care for fast, private screenshot organization.  
Enjoying SnapVault? [☕ Buy me a coffee](https://buymeacoffee.com/akshaytare).

</div>
