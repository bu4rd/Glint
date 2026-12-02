# Features

## Listening

- **Search** (`Ctrl+K` anywhere): songs, artists, albums and playlists from YouTube Music and SoundCloud, interleaved so neither drowns the other. Paste a YouTube, YouTube Music or SoundCloud link to open it directly.
- **Search by lyrics**: type a line of a song you heard (four words or more) and Glint looks it up in Genius' lyrics index, then matches the result to a playable song. It shows up first as *Found by lyrics*.
- **Pages**: artists (every song, album and single), albums and playlists, with play counts and monthly listeners.
- **Radio**: start a radio from any song; with *Autoplay similar tracks* on, the queue never ends.
- **Fallbacks**: if a song won't play on one service (age restriction, region lock, DRM-protected label releases on SoundCloud, 30-second previews), Glint plays the same recording from the other.

## Home

- A hero with what you played last and the albums, playlists and artists you come back to.
- **Picked for you**: new songs from the last few artists you played.
- **Because you played …**: songs like your latest one.
- **From your searches**: songs from what you searched for lately.
- **More by …**: your most played artist's songs you haven't heard yet.
- **Jump back in**, **Your top artists**, **Recently played**.

## Now playing and lyrics

- Full-screen view with the cover, an audio-reactive glow and **synced lyrics**.
- Lyrics come from a `.lrc` file next to your song, else [LRCLIB](https://lrclib.net), else Genius (words only, spread over the song).
- **Music videos** are often longer than the song (a scene before it, a break in the middle). Glint finds the plain song, compares how both sound over time and moves every line to where it's sung in the video.
- Output latency (Bluetooth headphones) is taken into account, so lines light up with the voice.
- Lines early or late anyway? Nudge them, or click the line being sung (*Tap to sync*).
- **Lyric cards**: pick up to 8 lines and save or copy a picture of them.

## Sound

- **Equalizer** with 10 bands and presets (Hi-Fi, Bass, Vocal, Laptop…).
- **Speed and pitch**, linked (vinyl) or independent.
- **Reverb** and **3D audio**: the song circles your head (HRTF; best with headphones).
- Effects only run while they're on, so they cost nothing otherwise.

## Library

- Add **files or folders** (MP3, FLAC, M4A, AAC, OGG, Opus, WAV, WebM), or drop them on the window. Tags, cover art (embedded, or `cover.jpg` / `folder.jpg`) and lengths are read automatically; albums group themselves. Files stay where they are.
- **Liked songs**, your own **playlists** (cover, banner, colours, fonts) and history.
- **Smart shuffle** (click shuffle twice): each song flows from the last (genre, artist, era), no artist twice in a row, and a recommended song every few tracks.

## Offline

- Every song you play is cached on disk, so replays and the next song start instantly. The oldest go past the size limit (Settings → Storage).
- **Download liked songs** keeps them for offline listening, with their own limit.

## Windows and Discord

- **Taskbar buttons** in the preview: Like, Previous, Play/Pause, Next. Media keys work too.
- **Start with Windows** and a **welcome back** screen that starts a song picked from your recent listening (both can be turned off in Settings → Playback).
- **Discord**: "Listening to Glint" with the song, artist, cover and a progress bar. Friends see a *Play on Glint* button that opens the song in their Glint.
- While Glint is minimized it only plays: the page stops updating and nothing is fetched for it.

## Sharing

- Share a song or playlist: Glint makes a page with Open Graph tags (link previews), a 30-second preview player and an embeddable card (`<iframe>`). *Save on Glint* / *Play on Glint* open it in the app.

## YouTube account (optional)

- Sign in the way a TV does: Glint shows a code, you enter it at youtube.com/activate. Needed only for age-restricted songs.
