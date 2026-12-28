<div align="center">

<img src="../src-tauri/icons/128x128.png" alt="SnapVault logo" width="72" height="72" />

# SnapVault User Guide

### Search every word **inside** your screenshots — 100% private and offline.

*Offline OCR · Instant search · Auto-sorting · Zero accounts or cloud uploads*

</div>

---

## Table of Contents

1. [Getting Started](#-1-getting-started)
2. [Adding Screenshots](#-2-adding-screenshots)
3. [Browsing & Viewing](#-3-browsing--viewing)
4. [Finding Anything Instantly](#-4-finding-anything-instantly)
5. [Reading & Editing Text in Screenshots](#-5-reading--editing-text-in-screenshots)
6. [Organizing Your Library](#-6-organizing-your-library)
7. [Duplicates & Similar Screenshots](#-7-duplicates--similar-screenshots)
8. [QR Code Reader](#-8-qr-code-reader)
9. [Editing & Redacting Sensitive Info](#-9-editing--redacting-sensitive-info)
10. [Trash, Restoring & Deleting Permanently](#-10-trash-restoring--deleting-permanently)
11. [Backups & Restoring Your Library](#-11-backups--restoring-your-library)
12. [Settings & Appearance](#-12-settings--appearance)
13. [Keyboard Shortcuts](#-13-keyboard-shortcuts)
14. [Privacy & Safety](#-14-privacy--safety)
15. [Frequently Asked Questions](#-15-frequently-asked-questions)

---

## 1. Getting Started

When you open SnapVault for the first time, setup takes less than 30 seconds:

1. **Choose your library folder** — SnapVault pre-fills a convenient default location (`Pictures\SnapVault Library` on Windows). Click **Browse** if you prefer a different folder.
2. **Watch your default screenshots folder** — Keep **"Watch default screenshots folder"** checked so new screenshots you take with **`Win + PrtScn`** or **Snipping Tool** are added automatically.
3. Click **Get started** — SnapVault creates your library folder and starts importing your existing screenshots smoothly in the background while keeping the app completely responsive.

> **Tip:** Your original files are always copied into SnapVault — they are **never** moved, renamed, or deleted.

---

## 2. Adding Screenshots

SnapVault gives you five effortless ways to bring screenshots in:

| Method | How to do it | Best for |
| :--- | :--- | :--- |
| **Watched folders** | Automatic once enabled in Onboarding or **Settings → Watched folders** | Daily `Win + PrtScn` and Snipping Tool captures |
| **Drag & drop** | Drag any PNG, JPEG, WebP, or BMP image straight onto the SnapVault window | Quick one-off imports from anywhere |
| **Import button** | Click **Import** in the top-right bar to choose one or many images | Bulk importing from existing folders |
| **Paste from clipboard** | Press **`Ctrl + V`** anywhere in SnapVault (outside text boxes) | Plain **`PrtScn`** or copied images |
| **Capture screen** | Click **Capture** in the top bar or press **`Ctrl + Shift + S`** from anywhere | Instant full-screen capture directly into your library |

### Live Background Sync
When SnapVault detects new screenshots in your watched folders, a subtle **sync progress bar** appears at the bottom of the window showing how many images have been imported. You can keep browsing, searching, and organizing without waiting.

---

## 3. Browsing & Viewing

### Views
Switch between three ways to explore your screenshots from the top toolbar:
- **Grid view** — Visual cards with an adjustable thumbnail size slider (`160–320 px`).
- **List view** — Compact table showing name, file type, dimensions, size, and import date.
- **Timeline** — Toggle **Timeline** to group screenshots neatly by day.

### Sorting & Pagination
- Sort by **Newest**, **Oldest**, **Name (A–Z)**, **Largest**, or **Highest resolution**.
- Large libraries use clean **numbered pagination** (`Prev · 1 2 3 … Next`) with 100 screenshots per page so browsing stays fast and smooth.

### Full-Screen Preview
Double-click any screenshot (or click **Open preview** in the right details panel) to inspect it full screen:
- Use **Prev / Next** buttons or **`←` / `→`** arrow keys to move through screenshots.
- Toggle **Fit / 100%** to inspect fine text and details.
- Press **`Esc`** to close.

### Multi-Selecting Screenshots
Select multiple screenshots just like your computer's file explorer:
- **`Ctrl + Click`** (Windows/Linux) or **`Cmd + Click`** (macOS): select or deselect individual items.
- **`Shift + Click`**: select a continuous range between two screenshots.
- **`Ctrl + A`** / **`Cmd + A`**: select all visible screenshots.
- **`Esc`**: clear your selection.

---

## 4. Finding Anything Instantly

Press **`Ctrl + K`** from anywhere in SnapVault to focus the global search bar. You can search across:
- **Filenames**
- **Text detected inside screenshots**
- **Your edited text**
- **Notes, tags, and categories**

Combine search with the toolbar filters (**Category**, **Tag**, **File type**) and click **Clear filters** to reset anytime.

---

## 5. Reading & Editing Text in Screenshots

Open **Extracted text** in the left sidebar for a dedicated full-height reading workspace:

1. **Left list** — Filter by **All**, **Extracted**, or **Failed**, or type in the quick filter box to find a screenshot right away. Colored dots show each screenshot's status at a glance:
   - 🟢 **Extracted** — text was found and indexed for search.
   - ⚪ **No text** — scanned successfully, no readable text detected.
   - 🔴 **Failed** — could not scan; click **Scan text** to try again.
2. **Screenshot preview** — View the image side-by-side with its text, or click **Full screen** to zoom in.
3. **Detected text** — Read, copy, export to `.txt`, or click **Full screen** to open a wide distraction-free text reader (`Esc` to close).
4. **Your edited text** — Fix typos or add your own transcription. Your edits become instantly searchable while keeping the original detected text safely untouched.

### Scan All Text in One Click
Click **Scan all text** in the top-right corner of **Extracted text** to scan every remaining screenshot in the background. A live progress bar shows your percentage, ok/failed counts, and current file — and stays visible in the bottom status bar if you navigate elsewhere. Click **Stop scan** anytime to pause cleanly.

> **Note:** On Windows, offline text recognition uses Tesseract if installed on your computer (`winget install UB-Mannheim.TesseractOCR`).

---

## 6. Organizing Your Library

- **Favorites** — Click the star on any screenshot to pin it under **Favorites**.
- **Categories** — SnapVault can automatically sort screenshots into helpful categories like **Receipts, Errors, Code / Development, Charts, Design, Products, Conversations, Maps, Learning, Documents, Websites, and QR Codes**. Click **Auto-sort screenshots** on the **Categories** page anytime — any category you choose yourself is always kept.
- **Tags** — Add tags from the right details panel, or visit **Tags** to **rename** or **remove** tags cleanly (removing a tag never deletes your screenshots).
- **Collections** — Group related screenshots into named collections like *Tax Receipts* or *Design Ideas*. Deleting a collection only removes the group, never the images.
- **Smart Views** — On the **Collections** page, save a keyword search as a **Smart collection** so new matching screenshots show up automatically.
- **Notes** — Add private, searchable notes to any screenshot in the right details panel.

---

## 7. Duplicates & Similar Screenshots

Open **Duplicate review** in the left sidebar and switch between two tabs:
- **Exact duplicates** — Identical copies in your library.
- **Possibly similar** — Screenshots that look alike (for example, resized images or multiple takes of the same screen). Always review them before moving anything to Trash.

### Batch Actions
Click **Select group** on any cluster (or check individual screenshots) to unlock the quick action bar:
- **Add tag…** → apply a tag to every selected screenshot at once.
- **Group** → add them all to an existing or brand-new collection.
- **Trash** → move unwanted copies to Trash safely (with an **Undo** toast).

---

## 8. QR Code Reader

When a screenshot contains a QR code, SnapVault can read it safely offline:
- Open **QR codes** in the left sidebar, or check the **QR** tab in the right details panel.
- Click **Rescan** if you want to check an image again.
- Copy the full text with one click.
- **Safety first:** Website links always show a confirmation dialog with the exact address before opening. Wi-Fi, payment, and other codes are shown as safe plain text and are **never** executed automatically.

---

## 9. Editing & Redacting Sensitive Info

Select any screenshot and click **Edit copy / redact** in the right details panel:
- **Opaque redact** — Permanently blacks out private information (passwords, addresses, account numbers) by replacing the underlying image pixels.
- **Highlight** — Mark important lines in soft yellow.
- **Outline** — Draw crisp red boxes around key areas.
- **Rotate 90°** & **Undo** — Adjust quickly with full undo support.
- **Save as copy** — Saves your edited version as a brand-new screenshot while leaving the original untouched.
- **Export PNG** — Save the flattened image directly to your computer.

---

## 10. Trash, Restoring & Deleting Permanently

- Moving a screenshot to **Trash** hides it from your library and search while keeping its tags, collections, and notes intact.
- After trashing from Duplicate review, click **Undo** on the bottom toast to restore instantly.
- Visit **Trash** anytime to **Restore** screenshots or **Delete permanently** (always confirmed via a dialog first).
- Configure how long items stay in Trash under **Settings → Storage & index** (`Keep forever`, `7`, `14`, `30`, or `90` days; default is **30 days**).

---

## 11. Backups & Restoring Your Library

Keep a safe copy of your entire library under **Settings → Backup & restore**:
- **Create backup** — Choose any folder *outside* your library. SnapVault creates a verified copy of your screenshots, notes, tags, categories, and collections.
- **Restore from backup** — Select a backup folder. SnapVault verifies every file first, then asks you to pick an empty folder to restore into — keeping your current library completely safe and untouched if anything goes wrong.

---

## 12. Settings & Appearance

Under **Settings** in the bottom-left sidebar, you can:
- Switch between **Light**, **Dark**, and **System** themes.
- Add, rescan, or remove **Watched folders**.
- View **Storage & index** usage, **Clear thumbnail cache** (rebuilds automatically), **Rebuild search index**, and set **Trash retention**.
- Create or restore **Backups**.
- View and retry/cancel **Background jobs**.
- Check **Library location**, **Library format**, and **Text recognition** status.

---

## 13. Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| **`Ctrl + K`** | Focus global search |
| **`Ctrl + Shift + S`** | Capture your screen into SnapVault from anywhere |
| **`Ctrl + V`** | Paste a screenshot from your clipboard |
| **`Ctrl + Click`** / **`Cmd + Click`** | Toggle selection on multiple screenshots |
| **`Shift + Click`** | Select a range of screenshots |
| **`Ctrl + A`** / **`Cmd + A`** | Select all visible screenshots |
| **`←`** / **`→`** | Previous / Next screenshot in full-screen preview |
| **`Esc`** | Close preview, dialog, or clear selection |

---

## 14. Privacy & Safety

- **Works offline** — No internet connection required after installation.
- **No accounts, no ads, no tracking** — Your library never leaves your device.
- **Originals stay safe** — Importing copies files into your chosen folder and never modifies or deletes your source files.
- **Honest about encryption** — SnapVault does not password-protect your library folder yet. For sensitive screenshots, enable your computer's built-in drive encryption (such as **BitLocker** on Windows).

---

## 15. Frequently Asked Questions

<details>
<summary><strong>Why didn't pressing PrintScreen add a screenshot automatically?</strong></summary>
<br />
On Windows, plain <code>PrtScn</code> only copies the image to your clipboard without saving a file. Press <strong><code>Ctrl + V</code></strong> inside SnapVault to paste it right in, or use <strong><code>Win + PrtScn</code></strong> / Snipping Tool so it saves to <code>Pictures\Screenshots</code> for automatic watching.
</details>

<details>
<summary><strong>Does deleting a screenshot in SnapVault delete my original file?</strong></summary>
<br />
No. SnapVault keeps its own managed copy inside your chosen library folder. Moving to Trash or deleting permanently in SnapVault never touches the original file in your other folders.
</details>

<details>
<summary><strong>What happens if I rename or delete a tag or collection?</strong></summary>
<br />
Nothing happens to your screenshots — only the label or grouping is updated or removed.
</details>

<details>
<summary><strong>Does SnapVault ever overwrite my manually chosen categories?</strong></summary>
<br />
Never. Clicking <strong>Auto-sort screenshots</strong> only organizes screenshots that haven't been manually assigned by you.
</details>

<details>
<summary><strong>Why does Text recognition say "Not installed on this computer"?</strong></summary>
<br />
Install Tesseract locally on Windows with <code>winget install UB-Mannheim.TesseractOCR</code>, then restart SnapVault. Text recognition will switch to <strong>Ready (offline)</strong> automatically.
</details>

---

<div align="center">

[← Back to SnapVault README](../README.md) · [☕ Buy me a coffee](https://buymeacoffee.com/akshaytare)

</div>
