# Releasing

1. Update the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Add the changes to `CHANGELOG.md`.
3. Commit, then tag and push:
   ```bash
   git tag v1.2.3
   git push origin main --tags
   ```
4. The **Release** workflow (`.github/workflows/release.yml`) builds the installer on Windows and publishes it as a GitHub release for the tag, with the changelog as notes.
