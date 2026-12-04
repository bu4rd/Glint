<div align="center">
  <img src="docs/images/logo.png" width="120" alt="Glint logo" />
  <h1>Glint</h1>
  <p><b>A fast, clean desktop music player for YouTube Music, SoundCloud and your own files.</b></p>
  <p>
    <a href="https://github.com/bytezlol/Glint/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/bytezlol/Glint?color=3d3d45&label=release"></a>
    <a href="https://github.com/bytezlol/Glint/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/bytezlol/Glint/total?color=3d3d45"></a>
    <a href="https://github.com/bytezlol/Glint/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/bytezlol/Glint/actions/workflows/ci.yml/badge.svg"></a>
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-3d3d45">
    <img alt="Rust" src="https://img.shields.io/badge/core-Rust-3d3d45?logo=rust">
    <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-3d3d45"></a>
  </p>
  <p>
    <a href="#download">Download</a> ·
    <a href="docs/Features.md">Features</a> ·
    <a href="docs/Building.md">Building</a> ·
    <a href="docs/Architecture.md">Architecture</a> ·
    <a href="docs/FAQ.md">FAQ</a>
  </p>
  <sub>Made by bytez</sub>
</div>

<br />

<p align="center"><img src="docs/images/home.jpg" alt="Glint's home screen" width="900" /></p>

## About

Glint puts every song you listen to in one place: anything on **YouTube Music** or **SoundCloud**, plus the music files on your PC. Search once, press play, and it just works. No account, no ads between songs, no browser tab.

The app is a native desktop program for Windows, macOS and Linux with a **Rust** core built on [Tauri 2](https://tauri.app). Rust handles everything that isn't drawing: the YouTube Music and SoundCloud catalogs, streaming, the offline cache, your local library, lyrics, Discord and the taskbar. The UI is React, drawn by the system's own web view (WebView2, WebKit or WebKitGTK). The installer is small, it starts quickly, and it uses little memory while it plays.

## Features

| | |
| --- | --- |
| **Two catalogs, one search** | Songs, artists, albums and playlists from YouTube Music and SoundCloud together. Paste any link and it opens. |
| **Find a song by its lyrics** | Type a line you heard and Glint finds the song (Genius' lyrics index), matched to something playable. |
| **Synced lyrics** | Lines light up as they're sung (LRCLIB, your `.lrc` files, Genius). Music videos with a longer intro are lined up with the song by ear. |
| **Your own music** | Add files or folders. Tags, cover art and lengths are read for you; albums group themselves. |
| **Made for you** | A home page with picks from what you play and search for, "Because you played …", your top artists and more. |
| **Smart shuffle** | Orders songs so each flows into the next and slips in recommendations, so the queue never runs dry. |
| **Sound** | 10-band equalizer with presets, speed and pitch, reverb and 3D audio that circles your head. |
| **Offline** | Played songs are cached; liked songs can be kept for offline listening. |
| **Discord** | "Listening to Glint" with the song, cover and progress. Friends get a "Play on Glint" button. |
| **Desktop** | Media keys, start when you sign in, a "welcome back" song when you open it, taskbar buttons on Windows. |
| **Sharing** | Share a song or playlist as a page with a preview player and an embeddable card. |

See [docs/Features.md](docs/Features.md) for details.

<p align="center"><img src="docs/images/lyrics.jpg" alt="Synced lyrics in Glint" width="900" /></p>

## Download

Get the file for your computer from the [latest release](https://github.com/bytezlol/Glint/releases/latest), then search for a song and press play. Glint updates itself from then on.

| | File | |
| --- | --- | --- |
| **Windows** 10 / 11 | `Glint_x.y.z_x64-setup.exe` | Run it. Glint installs for your user only (no admin needed) and starts. |
| **macOS** 11+ | `Glint_x.y.z_universal.dmg` | Open it and drag Glint into Applications. Works on Apple silicon and Intel. |
| **Linux** | `Glint_x.y.z_amd64.AppImage` | Runs on any distro: make it executable and open it. Prefer a package? Take the `.deb` (Ubuntu, Debian, Mint) or `.rpm` (Fedora, openSUSE). |

> [!NOTE]
> Glint isn't code-signed yet. On Windows, SmartScreen may say *"Windows protected your PC"*: choose **More info → Run anyway**. On macOS, the first launch is blocked: open **System Settings → Privacy & Security** and choose **Open Anyway**.

## Getting started (from source)

```bash
git clone https://github.com/bytezlol/Glint.git
cd Glint
npm install
npm run dev
```

You need [Node.js 22+](https://nodejs.org), [Rust](https://rustup.rs) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your system. Build the installer with `npm run build`. See [docs/Building.md](docs/Building.md).

## Project structure

```
Glint/
├─ .github/             CI, release workflow, issue and PR templates
├─ docs/                documentation and screenshots
├─ public/              app icon and logo
├─ scripts/             developer scripts (build helper)
├─ site/                the "Play on Glint" link page used by Discord buttons
├─ src/                 the UI (React + TypeScript + Tailwind)
│  ├─ components/       player bar, now playing, lyrics, search, shelves…
│  ├─ pages/            Home, Search, Library, Discover, Radio, Settings
│  ├─ lib/              player engine, lyrics, recommendations, effects, stores
│  ├─ platform/         the bridge between the UI and the Rust core
│  └─ ytworker/         YouTube TV playback, run in a hidden youtube.com page
└─ src-tauri/           the Rust core
   ├─ src/sources/      YouTube Music + SoundCloud catalogs, lyrics, HLS
   ├─ src/playback.rs   turning a song id into audio, with fallbacks
   ├─ src/media.rs      glint-media:// protocol (streaming with seeking)
   ├─ src/cache.rs      offline cache and downloads
   ├─ src/library.rs    your music files
   ├─ src/discord.rs    Discord Rich Presence
   ├─ src/taskbar.rs    Windows taskbar buttons
   └─ src/share.rs      share pages and embeds
```

## Documentation

| Document | |
| --- | --- |
| [Features](docs/Features.md) | What every page and option does |
| [Installation](docs/Installation.md) | Installing, updating, uninstalling, where your data lives |
| [Building](docs/Building.md) | Running from source and building the installer |
| [Architecture](docs/Architecture.md) | How the Rust core and the UI fit together |
| [Releasing](docs/Releasing.md) | Publishing a new version |
| [FAQ](docs/FAQ.md) | Common questions and troubleshooting |

## Contributing

Pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Security issues: see [SECURITY.md](SECURITY.md).

## Disclaimer

Glint is an independent project and is **not affiliated with, endorsed by, or supported by** Google, YouTube, SoundCloud, Genius, LRCLIB or Discord. All trademarks belong to their owners. Glint plays what these services make publicly available; respect their terms and the rights of artists.

## License

[MIT](LICENSE) © bytez
