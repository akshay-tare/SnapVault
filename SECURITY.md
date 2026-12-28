# Security Policy

SnapVault is a standalone, offline-first desktop application. User screenshots, extracted text, QR payloads, and databases stay on the user's computer.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through **GitHub Security Advisories** (`Security` tab → `Report a vulnerability`) on this repository. Include:

- A clear description of the issue and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected version and operating system

We will acknowledge reports as quickly as possible and coordinate a fix before public disclosure.

## Important security note

Current `v0.1.0` libraries are stored unencrypted inside the user's chosen local OS folder. Users who need encryption at rest should enable full-disk encryption (e.g. BitLocker on Windows, FileVault on macOS, or LUKS on Linux).
