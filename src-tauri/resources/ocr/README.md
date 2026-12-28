# Local OCR Resources (Tesseract)

SnapVault performs **100% offline OCR** using a local `tesseract` executable when available on `PATH`.

- **Windows**: Install Tesseract OCR (e.g. `winget install UB-Mannheim.TesseractOCR` or official installer) and make sure `tesseract.exe` is on your `PATH`.
- **Language packs**: Ensure English (`eng.traineddata`) is installed. Additional packs (Hindi, Marathi, etc.) are planned for P1.
- Do not commit large binaries or unverified language packs to Git.
