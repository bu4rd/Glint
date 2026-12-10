//! Glint's website backend: one Vercel function that answers every `/api/<op>` request.
//!
//! It is a thin layer over `glint-core` (the same Rust code the desktop app uses), so search,
//! artist / album pages, radio and stream resolving behave exactly like the app. Nothing is
//! stored: no database, no files. Answers are cached by Vercel's edge instead.

use glint_core::playback::{self, Resolved};
use glint_core::sources::{self, Scope};
use serde::Serialize;
use std::collections::HashMap;
use http_body_util::StreamBody;
use hyper::body::{Bytes, Frame};
use std::time::Duration;
use tokio_stream::wrappers::ReceiverStream;
use vercel_runtime::{run, service_fn, Error, Request, Response, ResponseBody};

/// Largest slice of audio sent back per request. Browsers just ask for the next range.
const CHUNK: u64 = 3 * 1024 * 1024;

#[tokio::main]
async fn main() -> Result<(), Error> {
    // Serverless disks are read-only except /tmp; glint-core only touches disk for its (unused here) cache.
    std::env::set_var("HOME", "/tmp");
    std::env::set_var("XDG_CONFIG_HOME", "/tmp");
    run(service_fn(handler)).await
}

fn query(req: &Request) -> HashMap<String, String> {
    url::form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()).into_owned().collect()
}

fn clip(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn json<T: Serialize>(value: &T, cache: &str) -> Result<Response<ResponseBody>, Error> {
    Ok(Response::builder()
        .status(200)
        .header("content-type", "application/json; charset=utf-8")
        .header("cache-control", cache)
        .body(ResponseBody::from(serde_json::to_string(value)?))?)
}

fn fail(status: u16, message: &str) -> Result<Response<ResponseBody>, Error> {
    Ok(Response::builder()
        .status(status)
        .header("content-type", "application/json; charset=utf-8")
        .header("cache-control", "no-store")
        .body(ResponseBody::from(serde_json::json!({ "error": message }).to_string()))?)
}

/// Public catalog data is the same for everyone, so let Vercel's edge keep it for a few minutes.
const SHARED: &str = "public, s-maxage=300, stale-while-revalidate=3600";

async fn handler(req: Request) -> Result<Response<ResponseBody>, Error> {
    let q = query(&req);
    let get = |k: &str| q.get(k).map(String::as_str).unwrap_or("");
    let op = get("op");

    match op {
        "search" => {
            let scope = match get("source") {
                "youtube" => Scope::Youtube,
                "soundcloud" => Scope::Soundcloud,
                _ => Scope::All,
            };
            match sources::search(&clip(get("q"), 300), scope).await {
                Ok(answer) => json(&answer, SHARED),
                Err(e) => fail(502, &e.to_string()),
            }
        }
        "page" => match sources::page(&clip(get("id"), 200)).await {
            Ok(page) => json(&page, SHARED),
            Err(e) => fail(502, &e.to_string()),
        },
        "radio" => match sources::radio(&clip(get("id"), 200), 25).await {
            Ok(tracks) => json(&tracks, SHARED),
            Err(e) => fail(502, &e.to_string()),
        },
        "track" => match sources::track(&clip(get("id"), 200)).await {
            Ok(track) => json(&track, SHARED),
            Err(e) => fail(502, &e.to_string()),
        },
        "version" => {
            let length = get("length").parse::<f64>().unwrap_or(0.0);
            let found = sources::song_version(&clip(get("title"), 200), &clip(get("artist"), 200), length, get("not")).await;
            json(&found, SHARED)
        }
        "stream" => stream(get("id"), req.headers().get("range").and_then(|v| v.to_str().ok())).await,
        "health" => json(&serde_json::json!({ "ok": true }), "no-store"),
        _ => fail(404, "Unknown request"),
    }
}

/// Parses `Range: bytes=a-b` against a known size and caps the slice at [`CHUNK`].
fn parse_range(range: Option<&str>, size: u64) -> Option<(u64, u64)> {
    let spec = range?.trim().strip_prefix("bytes=")?;
    let (a, b) = spec.split_once('-')?;
    if size == 0 {
        return None;
    }
    let start: u64 = if a.is_empty() { size.saturating_sub(b.parse().ok()?) } else { a.parse().ok()? };
    let end = if b.is_empty() || a.is_empty() { size - 1 } else { b.parse::<u64>().ok()?.min(size - 1) };
    let end = end.min(start.saturating_add(CHUNK - 1));
    (start <= end).then_some((start, end))
}

fn audio(status: u16, mime: &str, content_range: Option<String>, body: Vec<u8>) -> Result<Response<ResponseBody>, Error> {
    let mut res = Response::builder()
        .status(status)
        .header("content-type", mime)
        .header("accept-ranges", "bytes")
        .header("cache-control", "private, max-age=0, no-store");
    if let Some(range) = content_range {
        res = res.header("content-range", range);
    }
    Ok(res.body(ResponseBody::from(body))?)
}

fn stream_body(mut res: reqwest::Response, status: u16, mime: &str, content_range: Option<String>, length: Option<String>) -> Result<Response<ResponseBody>, Error> {
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Frame<Bytes>, Error>>(8);
    tokio::spawn(async move {
        loop {
            match res.chunk().await {
                Ok(Some(bytes)) => {
                    if tx.send(Ok(Frame::data(bytes))).await.is_err() {
                        break;
                    }
                }
                Ok(None) => break,
                Err(e) => {
                    let _ = tx.send(Err(e.into())).await;
                    break;
                }
            }
        }
    });
    let mut out = Response::builder()
        .status(status)
        .header("content-type", mime)
        .header("accept-ranges", "bytes")
        .header("cache-control", "private, max-age=0, no-store");
    if let Some(range) = content_range {
        out = out.header("content-range", range);
    }
    if let Some(length) = length {
        out = out.header("content-length", length);
    }
    Ok(out.body(ResponseBody::from(StreamBody::new(ReceiverStream::new(rx))))?)
}

async fn stream(id: &str, range: Option<&str>) -> Result<Response<ResponseBody>, Error> {
    if !playback::is_playable_id(id) {
        return fail(404, "Not found");
    }
    for attempt in 0..2 {
        let resolved = match playback::resolve(id, attempt > 0).await {
            Ok(r) => r,
            Err(e) => return fail(502, &e.to_string()),
        };
        match resolved {
            Resolved::Bytes { bytes, mime } => {
                let size = bytes.len() as u64;
                return Ok(match parse_range(range, size) {
                    Some((start, end)) => {
                        let slice = bytes[start as usize..=end as usize].to_vec();
                        audio(206, &mime, Some(format!("bytes {start}-{end}/{size}")), slice)?
                    }
                    None => audio(200, &mime, None, bytes[..(CHUNK.min(size)) as usize].to_vec())?,
                });
            }
            Resolved::Url { url, mime, user_agent, .. } => {
                // Ask upstream for a bounded slice so one request never has to carry a whole song.
                let wanted = match range.and_then(|r| r.strip_prefix("bytes=")).and_then(|r| r.split_once('-')) {
                    Some((a, b)) if !a.is_empty() => {
                        let start = a.parse::<u64>().unwrap_or(0);
                        let cap = start.saturating_add(CHUNK - 1);
                        let end = b.parse::<u64>().map(|e| e.min(cap)).unwrap_or(cap);
                        format!("bytes={start}-{end}")
                    }
                    _ => format!("bytes=0-{}", CHUNK - 1),
                };
                let mut req = glint_core::http::client().get(&url).header("range", &wanted).timeout(Duration::from_secs(25));
                if let Some(ua) = user_agent {
                    req = req.header("user-agent", ua);
                }
                let res = match req.send().await {
                    Ok(r) => r,
                    Err(_) => return fail(502, "The music service didn't answer"),
                };
                let status = res.status().as_u16();
                if matches!(status, 403 | 410) && attempt == 0 {
                    playback::forget(id);
                    continue;
                }
                if !res.status().is_success() {
                    return fail(502, &format!("The music service refused the stream (HTTP {status})"));
                }
                let content_range = res.headers().get("content-range").and_then(|v| v.to_str().ok()).map(str::to_owned);
                let length = res.headers().get("content-length").and_then(|v| v.to_str().ok()).map(str::to_owned);

                // Normal case: the music service honoured the range, so pass its bytes on as they
                // arrive. Playback starts after the first packet instead of after the whole slice.
                if status == 206 || (status == 200 && range.is_none()) {
                    return stream_body(res, if range.is_some() { status } else { 200 }, &mime, content_range, length);
                }

                // It ignored the range and sent the whole file: slice it ourselves.
                let body = res.bytes().await.map(|b| b.to_vec()).unwrap_or_default();
                let size = body.len() as u64;
                let (start, end) = parse_range(range, size).unwrap_or((0, CHUNK.min(size).saturating_sub(1)));
                let slice = body.get(start as usize..=end as usize).unwrap_or_default().to_vec();
                return audio(206, &mime, Some(format!("bytes {start}-{end}/{size}")), slice);
            }
        }
    }
    fail(502, "Unavailable")
}
