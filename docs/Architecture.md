# Architecture

Glint is a [Tauri 2](https://tauri.app) app: a **Rust core** that does the work and a **React UI** drawn by WebView2.

```
┌──────────────────────────── UI (React, src/) ────────────────────────────┐
│ pages · components · player engine (Web Audio) · lyrics · recommendations │
│                         window.glint  (src/platform/tauri.ts)            │
└───────────────┬───────────────────────────────────────┬──────────────────┘
        commands │ (invoke)                    audio/art │ glint-media://
┌───────────────▼───────────────────────────────────────▼──────────────────┐
│                         Rust core (src-tauri/src/)                        │
│ sources/ytmusic  sources/soundcloud  sources/lyrics   playback   media   │
│ cache   library   store   discord   taskbar   share   youtube   web      │
└───────────────────────────────────────────────────────────────────────────┘
```

## The bridge

The UI never calls Tauri directly. `src/platform/tauri.ts` implements one interface, `window.glint` (typed in `src/vite-env.d.ts`), on top of Tauri commands and events. Before the app starts it loads your saved state from the core into `localStorage`, and every later change is mirrored back (`src/lib/persist.ts` → `store.rs`), so reinstalls and updates keep your library.

Every command is declared in `src-tauri/build.rs` and granted per window in `src-tauri/capabilities/`.

## Catalogs (`sources/`)

- **YouTube Music** (`sources/ytmusic/`): InnerTube requests as the `WEB_REMIX` client with this IP's visitor data. Mappers turn YouTube's deeply nested JSON into plain songs, artists, albums and playlists. Search merges three searches (all / songs / videos) and drops reactions, lessons and edits nobody asked for (`ranking.rs`).
- **SoundCloud** (`sources/soundcloud/`): api-v2 with the web player's client id, read from soundcloud.com's scripts and refreshed when it rotates.
- **Lyrics** (`sources/lyrics.rs`): Genius' lyric search and song pages.
- `sources/mod.rs` maps both catalogs to the shapes the UI receives and handles pasted links, artist pages and radio.

## Playback (`playback.rs`, `media.rs`)

A song id (`yt:<video>` / `sc:<id>`) becomes audio in `playback.rs`:

1. YouTube: player requests as clients whose answers carry plain audio URLs; the best Opus / AAC stream is checked before use.
2. Age-restricted and similar songs: the signed-in TV client (below).
3. Otherwise the same recording from another upload, or from SoundCloud (and the other way round for DRM-protected SoundCloud releases).

`media.rs` serves `glint-media://stream/<id>` with byte ranges, so the player can seek: from the disk cache when the song is there, else straight from the service while a copy is kept (`cache.rs`). The same protocol serves your own files and pictures, but only those Glint imported (`library.rs`).

## Helper pages (`web.rs`, `src/ytworker/`)

Two things only work inside a real browser page on the site itself: Genius' lyrics search, and YouTube's TV checks (BotGuard, the player script's `n` value) together with SABR streaming. For those, Glint opens an invisible window on that site and runs a script there. For YouTube that's the worker bundle built from `src/ytworker/`. The answer comes back through `web_reply`. These pages may call nothing else, and they close after five idle minutes.

## In the UI

- `src/lib/player.ts`: queue, Web Audio graph (effects → 3D → analyser), media session, prefetching the next song.
- `src/lib/lyrics.ts` + `src/lib/align.ts`: lyrics lookup and lining music videos up with the song (comparing loudness over time, segment by segment).
- `src/lib/smart.ts`: smart shuffle and recommendations.
- `src/lib/effects.ts`, `src/lib/spatial.ts`: equalizer, speed / pitch, reverb, 3D audio. Nodes are only wired in while they're on.
