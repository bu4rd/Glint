//! Artwork from thumbnail lists: the square album art at a useful size.

use crate::json::{arr, num};
use crate::sources::model::Cover;
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

static ARTWORK_HOST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)(?:[a-z0-9_-]+\.googleusercontent\.com|yt3\.ggpht\.com)").unwrap());
static SIZED_WH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"=w\d+-h\d+(?:-[a-zA-Z0-9_-]+)*").unwrap());
static SIZED_S: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"=s\d+(?:-[a-zA-Z0-9_-]+)*").unwrap());

struct Entry {
    url: String,
    width: u32,
    height: u32,
}

pub fn is_artwork_host(url: &str) -> bool {
    ARTWORK_HOST.is_match(url)
}

/// The same googleusercontent picture at `size`×`size` (0 = original size).
pub fn square_url(url: &str, size: u32) -> String {
    if !is_artwork_host(url) {
        return url.to_owned();
    }
    let suffix = if size == 0 { "=s0".to_owned() } else { format!("=w{size}-h{size}-l90-rj") };
    if SIZED_WH.is_match(url) {
        SIZED_WH.replace(url, suffix.as_str()).into_owned()
    } else if SIZED_S.is_match(url) {
        SIZED_S.replace(url, suffix.as_str()).into_owned()
    } else {
        format!("{url}{suffix}")
    }
}

fn entries(thumbnail: &Value) -> Vec<Entry> {
    let inner = &thumbnail["musicThumbnailRenderer"]["thumbnail"];
    let list = if inner.is_object() { inner } else { thumbnail };
    arr(&list["thumbnails"])
        .iter()
        .filter_map(|e| {
            Some(Entry { url: e["url"].as_str()?.to_owned(), width: num(&e["width"]).unwrap_or(0.0) as u32, height: num(&e["height"]).unwrap_or(0.0) as u32 })
        })
        .collect()
}

fn is_square(e: &Entry) -> bool {
    if e.width > 0 && e.height > 0 {
        e.width == e.height || is_artwork_host(&e.url)
    } else {
        is_artwork_host(&e.url)
    }
}

/// The best cover in a thumbnail list. Artists get the original size, everything else 512px.
pub fn cover(thumbnail: &Value, artist: bool) -> Option<Cover> {
    let mut list = entries(thumbnail);
    list.sort_by_key(|e| std::cmp::Reverse(e.width.max(e.height)));
    if let Some(square) = list.iter().find(|e| is_square(e)) {
        let size = if artist { 0 } else { 512 };
        let dim = if size == 0 { square.width.max(1024) } else { size };
        return Some(Cover { url: square_url(&square.url, size), width: Some(dim), height: Some(dim) });
    }
    let best = list.first()?;
    let url = if artist && is_artwork_host(&best.url) { square_url(&best.url, 0) } else { best.url.clone() };
    Some(Cover { url, width: Some(best.width), height: Some(best.height) })
}

/// A video's own thumbnail, for rows without artwork.
pub fn video_cover(video_id: &str) -> Cover {
    Cover { url: format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"), width: Some(480), height: Some(360) }
}
