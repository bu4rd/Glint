//! Signed-in playback through YouTube's TV client, for songs that need an account (age
//! restricted, "Sign in to confirm"). YouTube's TV checks (BotGuard, the player script's "n"
//! value) and its SABR streaming only run inside a browser page, so this happens in a hidden
//! page on youtube.com running the worker bundle (`src/ytworker`); the song comes back whole.

use super::auth::{authorization, TV_UA};
use crate::error::{Error, Result};
use crate::web::{self, Page, Reply};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn init(app: AppHandle) {
    let _ = APP.set(app);
}

const WORKER: Page = Page {
    label: "ytworker",
    url: "https://www.youtube.com/robots.txt",
    user_agent: Some(TV_UA),
    script: Some(include_str!("../../../dist-worker/ytworker.js")),
};

/// The whole song and its type.
pub async fn audio(video_id: &str) -> Result<(Vec<u8>, String)> {
    let app = APP.get().ok_or_else(|| Error::msg("not ready"))?;
    let auth = authorization().await?.ok_or_else(|| Error::msg("Sign in to YouTube to play this"))?;
    let expr = format!("window.__glintWorker.tvAudio({video_id:?}, {auth:?})");
    match web::run(app, &WORKER, &expr, Duration::from_secs(120)).await? {
        Reply::Bytes(bytes) => {
            // webm starts with the EBML magic, mp4 with an "ftyp" box
            let mime = if bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) { "audio/webm" } else { "audio/mp4" };
            Ok((bytes, mime.to_owned()))
        }
        Reply::Text(t) => Err(Error::msg(t)),
    }
}
