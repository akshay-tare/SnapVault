# Stages local Windows Tesseract OCR binaries + eng.traineddata into src-tauri/resources/ocr/
# so Tauri bundles offline OCR directly inside the Windows installer.
# Prerequisite: winget install UB-Mannheim.TesseractOCR

$ErrorActionPreference = "Stop"

$srcDir = "C:\Program Files\Tesseract-OCR"
if (-not (Test-Path "$srcDir\tesseract.exe")) {
  throw "Tesseract not found at $srcDir. Install it first with: winget install --id UB-Mannheim.TesseractOCR -e"
}

$destDir = Join-Path $PSScriptRoot "..\src-tauri\resources\ocr"
$tessDataDest = Join-Path $destDir "tessdata"
New-Item -ItemType Directory -Force -Path $tessDataDest | Out-Null

# Copy tesseract.exe and runtime DLLs
Copy-Item -Path "$srcDir\tesseract.exe" -Destination $destDir -Force
Get-ChildItem -Path $srcDir -Filter "*.dll" -File | ForEach-Object {
  Copy-Item -Path $_.FullName -Destination $destDir -Force
}

# Copy English language model only (keep installer compact)
Copy-Item -Path "$srcDir\tessdata\eng.traineddata" -Destination $tessDataDest -Force

$count = (Get-ChildItem -Path $destDir -Recurse -File | Where-Object { $_.Name -ne "README.md" }).Count
$bytes = (Get-ChildItem -Path $destDir -Recurse -File | Where-Object { $_.Name -ne "README.md" } | Measure-Object -Property Length -Sum).Sum
Write-Host ("Staged {0} OCR files ({1:N1} MB) into {2}" -f $count, ($bytes / 1MB), $destDir)
