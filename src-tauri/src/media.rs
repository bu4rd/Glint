//! `glint-media://`: how the UI gets audio and pictures. Songs stream with byte ranges (seeking):
//! from the disk cache when they're there, else straight from YouTube / SoundCloud while a copy is
//! kept for next time. Local files and pictures are served only if Glint imported them.

use crate::playback::{self, Resolved};
use crate::{cache, http::client, library};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::time::Duration;

/// A range request answers at most this much at once; the player asks for the rest as it plays.
const CHUNK: u64 = 4 * 1024 * 1024;

pub struct Media {
    pub status: u16,
    pub mime: String,
    pub headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

impl Media {
    fn error(status: u16, text: &str) -> Self {
        Self { status, mime: "text/plain".into(), headers: vec![], body: text.as_bytes().to_vec() }
    }
}

/// `bytes=a-b` → (start, inclusive end) within `size`.
fn parse_range(range: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let spec = range?.trim().strip_prefix("bytes=")?;
    let (a, b) = spec.split_once('-')?;
    if size == 0 {
        return None;
    }
    let start: u64 = if a.is_empty() { size.saturating_sub(b.parse().ok()?) } else { a.parse().ok()? };
    let end = if b.is_empty() || a.is_empty() { (start + CHUNK - 1).min(size - 1) } else { b.parse::<u64>().ok()?.min(size - 1) };
    (start <= end).then_some((start, end))
}

fn sliced(bytes: &[u8], mime: &str, range: Option<&str>) -> Media {
    let size = bytes.len() as u64;
    match parse_range(range, size) {
        Some((start, end)) => Media {
            status: 206,
            mime: mime.into(),
            headers: vec![("content-range", format!("bytes {start}-{end}/{size}"))],
            body: bytes[start as usize..=end as usize].to_vec(),
        },
        None => Media { status: 200, mime: mime.into(), headers: vec![], body: bytes.to_vec() },
    }
}

fn file(path: &Path, mime: &str, range: Option<&str>) -> Media {
    let Ok(mut f) = std::fs::File::open(path) else { return Media::error(404, "Not found") };
    let size = f.metadata().map(|m| m.len()).unwrap_or(0);
    match parse_range(range, size) {
        Some((start, end)) => {
            let mut body = vec![0; (end - start + 1) as usize];
            if f.seek(SeekFrom::Start(start)).and_then(|_| f.read_exact(&mut body)).is_err() {
                return Media::error(500, "read error");
            }
            Media { status: 206, mime: mime.into(), headers: vec![("content-range", format!("bytes {start}-{end}/{size}"))], body }
        }
        None => match std::fs::read(path) {
            Ok(body) => Media { status: 200, mime: mime.into(), headers: vec![], body },
            Err(_) => Media::error(404, "Not found"),
        },
    }
}

/// A streamed song (`yt:…` / `sc:…`).
pub async fn stream(id: &str, range: Option<&str>) -> Media {
    if !playback::is_playable_id(id) {
        return Media::error(404, "Not found");
    }
    if let Some(c) = cache::get(id) {
        return file(&c.path, &c.mime, range);
    }
    // keep a copy for next time, without slowing this play down
    let keep = id.to_owned();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        playback::fill(&keep, false).await;
    });
    for attempt in 0..2 {
        let resolved = match playback::resolve(id, attempt > 0).await {
            Ok(r) => r,
            Err(e) => {
                log::warn!("stream {id}: {e}");
                return Media::error(502, "Unavailable");
            }
        };
        match resolved {
            Resolved::Bytes { bytes, mime } => return sliced(&bytes, &mime, range),
            Resolved::Url { url, mime, user_agent, .. } => {
                // ask upstream for a bounded piece, like a browser would
                let wanted = match range.and_then(|r| r.strip_prefix("bytes=")).and_then(|r| r.split_once('-')) {
                    Some((a, "")) if !a.is_empty() => format!("bytes={a}-{}", a.parse::<u64>().unwrap_or(0) + CHUNK - 1),
                    Some((a, b)) => format!("bytes={a}-{b}"),
                    None => "bytes=0-".into(),
                };
                let mut req = client().get(&url).header("range", &wanted).timeout(Duration::from_secs(60));
                if let Some(ua) = user_agent {
                    req = req.header("user-agent", ua);
                }
                let res = match req.send().await {
                    Ok(r) => r,
                    Err(_) => return Media::error(502, "Upstream unreachable"),
                };
                let status = res.status().as_u16();
                if matches!(status, 403 | 410) && attempt == 0 {
                    playback::forget(id);
                    continue;
                }
                if !res.status().is_success() {
                    return Media::error(502, &format!("Upstream {status}"));
                }
                let content_range = res.headers().get("content-range").and_then(|v| v.to_str().ok()).map(str::to_owned);
                let body = res.bytes().await.map(|b| b.to_vec()).unwrap_or_default();
                // without a range asked for, answer the whole song as a plain 200
                if range.is_none() {
                    return Media { status: 200, mime, headers: vec![], body };
                }
                let headers = content_range.map(|c| vec![("content-range", c)]).unwrap_or_default();
                return Media { status, mime, headers, body };
            }
        }
    }
    Media::error(502, "Unavailable")
}

fn image_mime(name: &str) -> &'static str {
    match name.rsplit('.').next().map(str::to_lowercase).as_deref() {
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        _ => "image/jpeg",
    }
}

/// Answers one `glint-media` request: `<kind>/<name>`.
pub async fn handle(path: &str, range: Option<&str>) -> Media {
    let path = path.trim_start_matches('/');
    let (kind, raw) = path.split_once('/').unwrap_or((path, ""));
    let name = percent_encoding::percent_decode_str(raw).decode_utf8_lossy().into_owned();
    match kind {
        "stream" => stream(&name, range).await,
        "track" => match library::file_of(&name) {
            Some(p) => file(&p, library::mime_of(&p), range),
            None => Media::error(404, "Not found"),
        },
        "folder-cover" => match library::folder_cover_of(&name) {
            Some(p) => file(&p, image_mime(&p.to_string_lossy()), None),
            None => Media::error(404, "Not found"),
        },
        "cover" if library::is_cover_name(&name) => file(&library::cover_dir().join(&name), image_mime(&name), None),
        "image" if library::is_image_name(&name) => file(&library::image_dir().join(&name), image_mime(&name), None),
        _ => Media::error(404, "Not found"),
    }
}

/// The protocol handler Tauri calls; answers asynchronously so streaming never blocks the UI.
pub fn protocol(request: tauri::http::Request<Vec<u8>>, responder: tauri::UriSchemeResponder) {
    let path = request.uri().path().to_owned();
    let range = request.headers().get("range").and_then(|v| v.to_str().ok()).map(str::to_owned);
    tauri::async_runtime::spawn(async move {
        let media = handle(&path, range.as_deref()).await;
        let mut res = tauri::http::Response::builder()
            .status(media.status)
            .header("content-type", &media.mime)
            .header("accept-ranges", "bytes")
            .header("access-control-allow-origin", "*")
            .header("content-length", media.body.len().to_string());
        for (k, v) in &media.headers {
            res = res.header(*k, v);
        }
        responder.respond(res.body(media.body).unwrap_or_default());
    });
}
