# Installation

## Install

1. Download **`Glint_x.y.z_x64-setup.exe`** from the [latest release](https://github.com/bytezlol/Glint/releases/latest).
2. Run it. Glint installs for your user only, to `%LOCALAPPDATA%\Glint`, without admin rights.
3. Windows SmartScreen may warn that the installer isn't signed yet: choose **More info → Run anyway**.

WebView2 (the engine that draws the UI) is part of Windows 11. On Windows 10 the installer downloads it if it's missing.

## Update

Download the newer installer and run it; your library and settings stay.

## Uninstall

*Settings → Apps → Installed apps → Glint → Uninstall*. Your data folder is kept, so a reinstall picks up where you left off. Delete it too for a clean slate (see below).

## Where your data lives

Everything is in **`%APPDATA%\glint`**:

| Path | What |
| --- | --- |
| `glint-state.json` | library, liked songs, playlists, history, settings, queue |
| `library\index.json` | the music files you added (paths only) |
| `library\covers`, `library\images` | album art from your files, pictures for your playlists |
| `cache\audio` | cached and downloaded songs (limits in Settings → Storage) |
| `shares.json` | songs and playlists you shared |
| `youtube-auth.dat` | your YouTube sign-in, encrypted for your Windows account |

*Settings → About → Open data folder* takes you there.
