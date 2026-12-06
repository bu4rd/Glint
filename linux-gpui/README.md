# Glint for Linux (GPUI)

A native Linux build of Glint drawn with [GPUI](https://gpui.rs) instead of a WebKitGTK webview.
Windows and macOS keep the Tauri + React app in `src-tauri/` and `src/`.

Both apps share `glint-core/`: YouTube Music and SoundCloud search, stream resolving, the audio cache,
the YouTube sign-in and the saved state file (`~/.config/glint/glint-state.json`), so the library you
built in the Tauri app shows up here.

## Build

```sh
sudo apt-get install -y build-essential pkg-config libxkbcommon-dev libxkbcommon-x11-dev libwayland-dev \
  libvulkan-dev libfontconfig1-dev libfreetype-dev libssl-dev \
  libgstreamer1.0-dev gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav
cargo run --release
```

Audio goes through GStreamer's `playbin`, so the good, bad and libav plugin sets are needed at runtime
for Opus/WebM and AAC streams.

## Milestone 1 (this)

- Window with sidebar, Home (recently played, your playlists) and Search
- Searching YouTube Music and SoundCloud, playing a song, player bar with play/pause, previous, next, seek and volume
- Liked songs and playlists read from the same state the Tauri app saves

## Next milestones

1. Library writes: like/unlike, add to playlist, create/rename/delete playlists, play history, saved albums
2. Artist, album and playlist pages from search (`sources::page`), radio and song versions
3. Queue panel, shuffle, repeat, gapless prefetch, MPRIS media keys and desktop notifications
4. Now playing view and lyrics (synced lyrics need the Genius fetch moved off the hidden webview into `glint-core`)
5. Import: local files and folders (move `library.rs` into `glint-core`), links, clipboard and playlist files
6. Settings: cache size, offline downloads, data saver, start on login, YouTube sign-in
7. Profile and Glint accounts on useglint.lol, share links and the `glint://` deep links
8. Discord Rich Presence and the Discord gate (move `discord.rs`/`gate.rs` into `glint-core`)
9. Updater and packaging (AppImage, .deb, .rpm, Flatpak) plus a release job in `release.yml`
10. DJ mode
