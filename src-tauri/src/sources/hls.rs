//! Downloads a whole HLS audio stream (SoundCloud's aac / opus transcodings) into one buffer.

use crate::error::{Error, Result};
use crate::http::client;
use futures_util::{stream, StreamExt, TryStreamExt};
use regex::Regex;
use std::sync::LazyLock;

const MAX_BYTES: usize = 300 * 1024 * 1024;
const CONCURRENCY: usize = 6;

static KEY_METHOD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"METHOD=([A-Z0-9-]+)").unwrap());
static MAP_URI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"URI="([^"]+)""#).unwrap());

enum Playlist {
    Variant(String),
    Media { init: Option<String>, segments: Vec<String> },
}

fn parse(text: &str, base: &url::Url) -> Result<Playlist> {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    if lines.first() != Some(&"#EXTM3U") {
        return Err(Error::msg("Not an HLS playlist"));
    }
    let abs = |u: &str| base.join(u).map(|u| u.to_string()).map_err(|e| Error::msg(e.to_string()));
    let (mut init, mut segments) = (None, Vec::new());
    for (i, line) in lines.iter().enumerate() {
        if line.starts_with("#EXT-X-STREAM-INF") {
            let v = lines[i + 1..].iter().find(|l| !l.starts_with('#')).ok_or_else(|| Error::msg("HLS master playlist has no variants"))?;
            return Ok(Playlist::Variant(abs(v)?));
        }
        if line.starts_with("#EXT-X-KEY") {
            if KEY_METHOD.captures(line).is_some_and(|c| &c[1] != "NONE") {
                return Err(Error::msg("encrypted"));
            }
        } else if line.starts_with("#EXT-X-MAP") {
            if let Some(c) = MAP_URI.captures(line) {
                init = Some(abs(&c[1])?);
            }
        } else if !line.starts_with('#') {
            segments.push(abs(line)?);
        }
    }
    if segments.is_empty() {
        return Err(Error::msg("HLS playlist has no segments"));
    }
    Ok(Playlist::Media { init, segments })
}

async fn fetch(url: &str) -> Result<bytes::Bytes> {
    let mut last = Error::msg("HLS request failed");
    for _ in 0..2 {
        match client().get(url).send().await.and_then(reqwest::Response::error_for_status) {
            Ok(res) => match res.bytes().await {
                Ok(b) => return Ok(b),
                Err(e) => last = e.into(),
            },
            Err(e) => last = e.into(),
        }
    }
    Err(last)
}

pub async fn download(playlist_url: &str) -> Result<Vec<u8>> {
    let mut url = playlist_url.to_owned();
    for _ in 0..3 {
        let base = url::Url::parse(&url).map_err(|e| Error::msg(e.to_string()))?;
        let text = String::from_utf8_lossy(&fetch(&url).await?).into_owned();
        match parse(&text, &base)? {
            Playlist::Variant(next) => url = next,
            Playlist::Media { init, segments } => {
                let urls: Vec<String> = init.into_iter().chain(segments).collect();
                let parts: Vec<bytes::Bytes> = stream::iter(urls).map(|u| async move { fetch(&u).await }).buffered(CONCURRENCY).try_collect().await?;
                let total: usize = parts.iter().map(|p| p.len()).sum();
                if total > MAX_BYTES {
                    return Err(Error::msg("HLS stream is too large"));
                }
                let mut out = Vec::with_capacity(total);
                parts.iter().for_each(|p| out.extend_from_slice(p));
                return Ok(out);
            }
        }
    }
    Err(Error::msg("HLS playlist nests too deep"))
}
