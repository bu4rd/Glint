//! Discord activity: "Listening to Glint" with the song, artist, cover and a progress bar.
//! Talks to the Discord desktop app over its local pipe, so nobody signs in to anything.
//! Friends get a "Play on Glint" button; Discord's own Join hands them the song and position.

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::LazyLock;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::mpsc;

/// The Glint application on Discord (its name is the "Glint" in "Listening to Glint").
pub const APP_ID: &str = "1577395161439281162";

/// The https page behind the "Play on Glint" button (Discord only links https); it opens
/// glint://play/… on your friend's computer.
const LINK_PAGE: &str = "https://resonant-fox-0a45fb.netlify.app";

#[derive(Debug, Clone, Deserialize)]
pub struct Song {
    pub id: Option<String>,
    pub title: String,
    pub artist: String,
    pub cover: Option<String>,
    /// seconds
    pub duration: f64,
    pub position: f64,
    pub playing: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum Status {
    Off,
    Connecting,
    Connected {
        #[serde(skip_serializing_if = "Option::is_none")]
        user: Option<String>,
    },
    NoDiscord,
}

enum Msg {
    Song(Option<Song>),
    Enabled(bool),
}

static STATUS: LazyLock<Mutex<Status>> = LazyLock::new(|| Mutex::new(Status::Connecting));
static TX: std::sync::OnceLock<mpsc::UnboundedSender<Msg>> = std::sync::OnceLock::new();

pub fn status() -> Status {
    STATUS.lock().clone()
}

pub fn set_song(song: Option<Song>) {
    if let Some(tx) = TX.get() {
        let _ = tx.send(Msg::Song(song));
    }
}

pub fn set_enabled(on: bool) {
    if let Some(tx) = TX.get() {
        let _ = tx.send(Msg::Enabled(on));
    }
}

fn frame(op: u32, payload: &Value) -> Vec<u8> {
    let body = payload.to_string().into_bytes();
    let mut out = Vec::with_capacity(8 + body.len());
    out.extend_from_slice(&op.to_le_bytes());
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(&body);
    out
}

fn clip(s: &str) -> String {
    let t = s.trim();
    // Discord wants 2..128 characters
    if t.chars().count() < 2 {
        format!("{t}  ")
    } else {
        t.chars().take(128).collect()
    }
}

fn https(u: &Option<String>) -> Option<String> {
    u.as_ref().filter(|u| u.starts_with("https://") && u.len() <= 256).cloned()
}

fn link_ok(id: &Option<String>) -> Option<&str> {
    id.as_deref().filter(|id| crate::playback::is_playable_id(id))
}

fn activity(song: &Song) -> Value {
    let now = chrono::Utc::now().timestamp_millis() as f64;
    let mut a = json!({
        "type": 2,
        "status_display_type": 1,
        "details": clip(&song.title),
        "state": clip(&song.artist),
        "assets": { "large_image": https(&song.cover).unwrap_or_else(|| "glint".into()) },
    });
    if song.duration > 0.0 {
        a["timestamps"] = json!({ "start": (now - song.position * 1000.0) as i64, "end": (now + (song.duration - song.position) * 1000.0) as i64 });
    }
    if let Some(id) = link_ok(&song.id) {
        let mut q = url::form_urlencoded::Serializer::new(String::new());
        q.append_pair("id", id)
            .append_pair("ti", &song.title.chars().take(80).collect::<String>())
            .append_pair("ar", &song.artist.chars().take(60).collect::<String>());
        let base = q.finish();
        let with_cover =
            https(&song.cover).map(|c| format!("{LINK_PAGE}/?{base}&co={}", url::form_urlencoded::byte_serialize(c.as_bytes()).collect::<String>()));
        let url = with_cover.filter(|u| u.len() <= 512).unwrap_or_else(|| format!("{LINK_PAGE}/?{base}"));
        if url.len() <= 512 {
            a["buttons"] = json!([{ "label": "Play on Glint", "url": url }]);
        }
    }
    a
}

#[cfg(windows)]
async fn open_pipe() -> Option<tokio::net::windows::named_pipe::NamedPipeClient> {
    use tokio::net::windows::named_pipe::ClientOptions;
    (0..10).find_map(|i| ClientOptions::new().open(format!(r"\\?\pipe\discord-ipc-{i}")).ok())
}

/// Runs for the whole session: connects when Discord is open, reconnects when it comes back.
pub fn start(app: AppHandle) {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let _ = TX.set(tx);
    tauri::async_runtime::spawn(async move {
        let mut enabled = true;
        let mut song: Option<Song> = None;
        loop {
            if !enabled {
                *STATUS.lock() = Status::Off;
                match rx.recv().await {
                    Some(Msg::Enabled(on)) => enabled = on,
                    Some(Msg::Song(s)) => song = s,
                    None => return,
                }
                continue;
            }
            *STATUS.lock() = Status::Connecting;
            #[cfg(windows)]
            let pipe = open_pipe().await;
            #[cfg(not(windows))]
            let pipe: Option<tokio::net::UnixStream> = None;
            let Some(pipe) = pipe else {
                *STATUS.lock() = Status::NoDiscord;
                // try again in 15 s, or sooner when something changes
                tokio::select! {
                    msg = rx.recv() => match msg {
                        Some(Msg::Enabled(on)) => enabled = on,
                        Some(Msg::Song(s)) => song = s,
                        None => return,
                    },
                    _ = tokio::time::sleep(Duration::from_secs(15)) => {}
                }
                continue;
            };
            let (mut reader, mut writer) = tokio::io::split(pipe);
            if writer.write_all(&frame(0, &json!({ "v": 1, "client_id": APP_ID }))).await.is_err() {
                continue;
            }
            let (in_tx, mut in_rx) = mpsc::unbounded_channel::<Value>();
            let read_task = tauri::async_runtime::spawn(async move {
                let mut head = [0u8; 8];
                loop {
                    if reader.read_exact(&mut head).await.is_err() {
                        return;
                    }
                    let len = u32::from_le_bytes([head[4], head[5], head[6], head[7]]) as usize;
                    let mut body = vec![0; len];
                    if reader.read_exact(&mut body).await.is_err() {
                        return;
                    }
                    let op = u32::from_le_bytes([head[0], head[1], head[2], head[3]]);
                    if op == 2 {
                        return;
                    }
                    if let Ok(v) = serde_json::from_slice(&body) {
                        if in_tx.send(v).is_err() {
                            return;
                        }
                    }
                }
            });
            let mut ready = false;
            let mut last_push = tokio::time::Instant::now() - Duration::from_secs(10);
            let mut pending = false;
            loop {
                // Discord allows about 5 updates per 20 s: send at most one every 4 s
                let wait = (last_push + Duration::from_secs(4)).saturating_duration_since(tokio::time::Instant::now());
                tokio::select! {
                    incoming = in_rx.recv() => {
                        let Some(v) = incoming else { break };
                        match v["evt"].as_str() {
                            Some("READY") => {
                                ready = true;
                                *STATUS.lock() = Status::Connected { user: v["data"]["user"]["username"].as_str().map(str::to_owned) };
                                for evt in ["ACTIVITY_JOIN", "ACTIVITY_JOIN_REQUEST"] {
                                    let _ = writer.write_all(&frame(1, &json!({ "cmd": "SUBSCRIBE", "evt": evt, "nonce": uuid::Uuid::new_v4().to_string() }))).await;
                                }
                                pending = true;
                            }
                            // you clicked Join on a friend's status: play what they're playing, where they are
                            Some("ACTIVITY_JOIN") => {
                                if let Some(secret) = v["data"]["secret"].as_str() {
                                    let mut parts = secret.split('|');
                                    if let (Some(id), Some(t), Some(at)) = (parts.next(), parts.next(), parts.next()) {
                                        if crate::playback::is_playable_id(id) {
                                            let now = chrono::Utc::now().timestamp_millis() as f64;
                                            let position = t.parse::<f64>().unwrap_or(0.0) + ((now - at.parse::<f64>().unwrap_or(now)) / 1000.0).max(0.0);
                                            let _ = app.emit("glint:open", json!({ "id": id, "position": position, "along": true }));
                                        }
                                    }
                                }
                            }
                            // a friend asked to join: let them, it's only music
                            Some("ACTIVITY_JOIN_REQUEST") => {
                                if let Some(user) = v["data"]["user"]["id"].as_str() {
                                    let _ = writer.write_all(&frame(1, &json!({ "cmd": "SEND_ACTIVITY_JOIN_INVITE", "args": { "user_id": user }, "nonce": uuid::Uuid::new_v4().to_string() }))).await;
                                }
                            }
                            _ => {}
                        }
                    }
                    msg = rx.recv() => {
                        match msg {
                            Some(Msg::Song(s)) => {
                                let was_shown = song.as_ref().is_some_and(|s| s.playing);
                                let hides = !s.as_ref().is_some_and(|s| s.playing);
                                song = s;
                                // pausing hides it at once, without waiting for the limit
                                if was_shown && hides { last_push = tokio::time::Instant::now() - Duration::from_secs(10); }
                                pending = true;
                            }
                            Some(Msg::Enabled(on)) => {
                                enabled = on;
                                pending = true;
                            }
                            None => return,
                        }
                    }
                    _ = tokio::time::sleep(wait), if pending && ready => {
                        pending = false;
                        last_push = tokio::time::Instant::now();
                        let act = song.as_ref().filter(|s| s.playing && enabled).map(activity);
                        let payload = json!({ "cmd": "SET_ACTIVITY", "args": { "pid": std::process::id(), "activity": act }, "nonce": uuid::Uuid::new_v4().to_string() });
                        if writer.write_all(&frame(1, &payload)).await.is_err() { break; }
                        if !enabled { break; }
                    }
                }
            }
            read_task.abort();
            if enabled {
                *STATUS.lock() = Status::NoDiscord;
                tokio::time::sleep(Duration::from_secs(5)).await;
            }
        }
    });
}
