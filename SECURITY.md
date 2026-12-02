# Security Policy

## Supported versions

Only the [latest release](https://github.com/bytezlol/Glint/releases/latest) gets security fixes.

## Reporting a vulnerability

Please **don't** open a public issue. Use [GitHub's private vulnerability reporting](https://github.com/bytezlol/Glint/security/advisories/new) instead, with steps to reproduce and the version you tested. You'll get an answer within a week.

## How Glint protects you

- The UI can only reach the Rust core through a fixed list of commands (`src-tauri/build.rs`); each window is granted only what it needs (`src-tauri/capabilities/`).
- `glint-media://` only serves files you imported and Glint's own cache, never anything else on disk.
- Your YouTube sign-in is stored encrypted for your Windows account (DPAPI). Glint never sees your password.
- The share server listens on `127.0.0.1` only.
