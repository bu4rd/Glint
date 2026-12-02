//! SoundCloud records → catalog shapes. Ids: `sc:<n>` songs, `sc_user_<n>` artists,
//! `sc_playlist_<n>` sets.

use crate::json::{arr, trimmed};
use crate::sources::model::{Cover, Credit, Release, Track};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

static VARIANT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)-(?:large|t\d+x\d+|crop|original)(\.[a-z]+)$").unwrap());

pub fn track_id(id: impl std::fmt::Display) -> String {
    format!("sc:{id}")
}
pub fn user_id(id: impl std::fmt::Display) -> String {
    format!("sc_user_{id}")
}
pub fn playlist_id(id: impl std::fmt::Display) -> String {
    format!("sc_playlist_{id}")
}

/// Artwork at 500×500.
pub fn cover(raw: &Value) -> Option<Cover> {
    let url = trimmed(raw)?;
    Some(Cover { url: VARIANT.replace(&url, "-t500x500$1").into_owned(), width: Some(500), height: Some(500) })
}

pub fn artist_of(user: &Value) -> Option<Credit> {
    let id = user["id"].as_u64()?;
    Some(Credit::new(Some(user_id(id)), trimmed(&user["username"])?))
}

pub fn map_track(t: &Value) -> Option<Track> {
    let id = t["id"].as_u64()?;
    let title = trimmed(&t["title"])?;
    Some(Track {
        id: track_id(id),
        title,
        artists: artist_of(&t["user"]).into_iter().collect(),
        duration_ms: t["duration"].as_u64().unwrap_or(0),
        cover: cover(&t["artwork_url"]).or_else(|| cover(&t["user"]["avatar_url"])),
        explicit: t["publisher_metadata"]["explicit"] == true,
        plays: t["playback_count"].as_u64(),
        ..Default::default()
    })
}

pub fn map_tracks(list: &[Value]) -> Vec<Track> {
    list.iter().filter_map(map_track).collect()
}

pub fn year(record: &Value) -> Option<i32> {
    let date = trimmed(&record["release_date"]).or_else(|| trimmed(&record["display_date"])).or_else(|| trimmed(&record["created_at"]))?;
    date.get(..4)?.parse().ok().filter(|y| *y > 1900)
}

pub fn set_cover(record: &Value) -> Option<Cover> {
    cover(&record["artwork_url"])
        .or_else(|| cover(&arr(&record["tracks"]).first().unwrap_or(&Value::Null)["artwork_url"]))
        .or_else(|| cover(&record["user"]["avatar_url"]))
}

pub fn release(record: &Value) -> Option<Release> {
    Some(Release { id: playlist_id(record["id"].as_u64()?), title: trimmed(&record["title"])?, year: year(record), cover: set_cover(record), kind: None })
}

/// "Single" / "EP" for those, `None` for albums.
pub fn release_kind(record: &Value) -> Option<&'static str> {
    match record["set_type"].as_str().map(str::to_lowercase).as_deref() {
        Some("single") => Some("Single"),
        Some("ep") => Some("EP"),
        _ => None,
    }
}
