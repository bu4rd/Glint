//! A playable SoundCloud stream: progressive mp3 first (a signed url), else an HLS (aac / opus)
//! stream downloaded whole. Label releases are DRM encrypted and some songs are previews only:
//! those fail with a reason the player can show.

use super::{get, parse_track_id};
use crate::error::{Error, Result};
use crate::json::{arr, trimmed};
use crate::sources::hls;
use serde_json::Value;

/// Where the audio comes from.
pub enum Stream {
    Url { url: String, mime: String, expires_in_secs: u64 },
    Bytes { bytes: Vec<u8>, mime: String },
}

struct Transcoding {
    url: String,
    preset: String,
    protocol: String,
    mime: String,
    snipped: bool,
}

fn rank(t: &Transcoding) -> u8 {
    let mpeg = t.mime.starts_with("audio/mpeg");
    match (t.protocol.as_str(), mpeg) {
        ("progressive", true) => 0,
        ("progressive", false) => 1,
        (_, true) => 2,
        _ if t.mime.contains("mp4") => 3,
        _ => 4,
    }
}

fn mime_of(t: &Transcoding) -> &'static str {
    if t.mime.contains("opus") || t.preset.starts_with("opus") {
        "audio/ogg"
    } else if t.mime.contains("mp4") || t.mime.contains("aac") || t.preset.starts_with("aac") {
        "audio/mp4"
    } else {
        "audio/mpeg"
    }
}

pub async fn resolve(id: &str) -> Result<Stream> {
    let numeric = parse_track_id(id).ok_or_else(|| Error::msg("not_found"))?;
    let res = get(&format!("/tracks/{numeric}"), &[]).await?;
    match res.status().as_u16() {
        404 | 410 => return Err(Error::msg("not_found")),
        403 => return Err(Error::msg("blocked")),
        s if !(200..300).contains(&s) => return Err(Error::msg(format!("SoundCloud track lookup returned HTTP {s}"))),
        _ => {}
    }
    let track: Value = res.json().await?;
    let policy = track["policy"].as_str().unwrap_or("ALLOW").to_uppercase();
    let mut list: Vec<Transcoding> = arr(&track["media"]["transcodings"])
        .iter()
        .filter_map(|t| {
            Some(Transcoding {
                url: trimmed(&t["url"])?,
                preset: t["preset"].as_str().unwrap_or("").to_owned(),
                protocol: trimmed(&t["format"]["protocol"])?,
                mime: t["format"]["mime_type"].as_str().unwrap_or("").to_lowercase(),
                snipped: t["snipped"] == true,
            })
        })
        .collect();
    if policy == "BLOCK" {
        return Err(Error::msg("blocked"));
    }
    let (duration, full) = (track["duration"].as_u64().unwrap_or(0), track["full_duration"].as_u64().unwrap_or(0));
    let preview = policy == "SNIP" || (!list.is_empty() && list.iter().all(|t| t.snipped)) || (duration > 0 && full > 0 && duration + 5000 < full);
    if preview {
        return Err(Error::msg("preview_only"));
    }
    if track["streamable"] == false {
        return Err(Error::msg("not_streamable"));
    }
    // encrypted HLS (label releases) can't be played
    list.retain(|t| !t.snipped && (t.protocol == "progressive" || (t.protocol == "hls" && !t.mime.contains("mpegurl"))));
    list.sort_by_key(rank);
    if list.is_empty() {
        return Err(Error::msg("no_playable_transcoding"));
    }
    let auth = trimmed(&track["track_authorization"]);
    let mut last = Error::msg("no_playable_transcoding");
    for t in &list {
        let params: Vec<(&str, &str)> = auth.as_deref().map(|a| vec![("track_authorization", a)]).unwrap_or_default();
        let opened: Result<Stream> = async {
            let body: Value = get(&t.url, &params).await?.json().await?;
            let media = trimmed(&body["url"]).ok_or_else(|| Error::msg("SoundCloud stream url response has no url"))?;
            if t.protocol == "progressive" {
                Ok(Stream::Url { url: media, mime: mime_of(t).into(), expires_in_secs: 4 * 60 })
            } else {
                Ok(Stream::Bytes { bytes: hls::download(&media).await?, mime: mime_of(t).into() })
            }
        }
        .await;
        match opened {
            Ok(s) => return Ok(s),
            Err(e) => last = e,
        }
    }
    Err(last)
}
