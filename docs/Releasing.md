# Releasing

Glint updates itself from this repository's GitHub releases. There are two ways to ship.

## A new version

For bigger changes, or whenever the version number should go up.

1. Set the new version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Add a section for it to `CHANGELOG.md`.
3. Commit, then tag and push:
   ```bash
   git tag v1.2.0
   git push origin main --tags
   ```

The **Release** workflow builds the installer and publishes it with that changelog section as the notes. Everyone gets an update for the new version.

## An update to the current version

For fixes and small changes, without changing the version number.

1. Push your changes to `main`.
2. On GitHub, open **Actions → Release → Run workflow**.
3. Write what changed, one item per line, and click **Run workflow**.

The workflow rebuilds the app from `main`, replaces the installer on the current version's release and adds your notes on top of its changelog. Every build carries a build number (Settings → About shows it), so Glint offers the update even though the version stays the same.
