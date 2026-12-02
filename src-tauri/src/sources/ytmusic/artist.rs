//! Artist pages: header, top songs, albums, singles, and the discography pages behind them.

use super::collection::{browse_tracks, microformat_cover};
use super::counts::{is_verified, parse_listeners};
use super::text::{page_type, runs, text, year_of};
use super::thumbnail::cover;
use crate::json::{arr, find_first, walk};
use crate::sources::model::{ArtistPage, Credit, Release};
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

static LISTENERS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)[\d.,]+[KMBkmb]?\s*(?:monthly (?:audience|listeners)|слушателей за месяц|слухачів за місяць)").unwrap());
static BANNER_SIZE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"=w\d+-h\d+([^&]*)$").unwrap());

fn header(body: &Value) -> Option<&Value> {
    ["musicImmersiveHeaderRenderer", "musicVisualHeaderRenderer", "musicHeaderRenderer", "musicResponsiveHeaderRenderer"]
        .iter()
        .find_map(|k| find_first(body, k))
}

fn monthly_listeners(h: &Value) -> Option<String> {
    if let Some(direct) = text(&h["monthlyListenerCount"]) {
        return Some(direct);
    }
    if let Some(label) = h["monthlyListenerCount"]["accessibility"]["accessibilityData"]["label"].as_str() {
        if !label.trim().is_empty() {
            return Some(label.trim().to_owned());
        }
    }
    [&h["subtitle"], &h["secondSubtitle"]].into_iter().find_map(|v| text(v).and_then(|t| LISTENERS.find(&t).map(|m| m.as_str().to_owned())))
}

fn release_of(raw: &Value) -> Option<Release> {
    let item = &raw["musicTwoRowItemRenderer"];
    let title_runs = runs(&item["title"]);
    let from_title = title_runs.first().map(|r| &r["navigationEndpoint"]["browseEndpoint"]);
    let endpoint = from_title.filter(|e| e.is_object()).unwrap_or(&item["navigationEndpoint"]["browseEndpoint"]);
    let title = text(&item["title"])?;
    if page_type(endpoint) != Some("MUSIC_PAGE_TYPE_ALBUM") {
        return None;
    }
    Some(Release {
        id: endpoint["browseId"].as_str()?.to_owned(),
        title,
        year: year_of(&item["subtitle"]),
        cover: cover(&item["thumbnailRenderer"], false),
        kind: None,
    })
}

fn single_kind(raw: &Value) -> &'static str {
    let first = runs(&raw["musicTwoRowItemRenderer"]["subtitle"]).first().and_then(|r| r["text"].as_str()).unwrap_or("");
    if first.trim().eq_ignore_ascii_case("ep") {
        "EP"
    } else {
        "Single"
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Shelf {
    Albums,
    Singles,
}

fn carousels(body: &Value) -> Vec<(Shelf, &Value)> {
    let mut found = Vec::new();
    walk(body, &mut |record| {
        let Some(carousel) = record.get("musicCarouselShelfRenderer") else { return false };
        let title = text(&carousel["header"]["musicCarouselShelfBasicHeaderRenderer"]["title"]).map(|t| t.to_lowercase());
        match title.as_deref() {
            Some("albums") => found.push((Shelf::Albums, carousel)),
            Some("singles & eps") => found.push((Shelf::Singles, carousel)),
            _ => {}
        }
        true
    });
    found
}

/// The widest picture of the header: the banner behind the artist's name.
fn banner(header: &Value) -> Option<String> {
    let mut all: Vec<(String, f64, f64)> = Vec::new();
    fn collect(v: &Value, depth: u8, out: &mut Vec<(String, f64, f64)>) {
        if depth > 8 {
            return;
        }
        if let Some(map) = v.as_object() {
            if let Some(list) = map.get("thumbnails").and_then(Value::as_array) {
                for t in list {
                    if let Some(url) = t["url"].as_str() {
                        out.push((url.to_owned(), t["width"].as_f64().unwrap_or(0.0), t["height"].as_f64().unwrap_or(0.0)));
                    }
                }
                return;
            }
            for (k, child) in map {
                if k != "foregroundThumbnail" {
                    collect(child, depth + 1, out);
                }
            }
        }
    }
    collect(&header["thumbnail"], 0, &mut all);
    let wide = all.into_iter().filter(|(_, w, h)| *w > h * 1.3).max_by(|a, b| a.1.total_cmp(&b.1))?;
    Some(BANNER_SIZE.replace(&wide.0, "=w2120-h1192$1").into_owned())
}

pub fn map_artist(id: &str, body: &Value) -> Option<ArtistPage> {
    let h = header(body)?;
    let name = text(&h["title"])?;
    let listeners = monthly_listeners(h);
    let followers = text(&h["subscriptionButton"]["subscribeButtonRenderer"]["subscriberCountText"]).and_then(|t| parse_listeners(&t));
    let mut page = ArtistPage {
        id: id.to_owned(),
        verified: is_verified(listeners.as_deref()),
        cover: microformat_cover(body, true).or_else(|| cover(&h["thumbnail"], true)),
        banner: banner(h),
        bio: text(&h["description"]),
        followers,
        monthly_listeners: listeners,
        tracks: browse_tracks(body, &[Credit::new(Some(id.to_owned()), name.clone())], false),
        name,
        ..Default::default()
    };
    let mut seen = HashSet::new();
    for (shelf, carousel) in carousels(body) {
        for raw in arr(&carousel["contents"]) {
            let Some(mut release) = release_of(raw) else { continue };
            if !seen.insert(release.id.clone()) {
                continue;
            }
            if shelf == Shelf::Albums {
                page.albums.push(release);
            } else {
                release.kind = Some(single_kind(raw));
                page.singles.push(release);
            }
        }
    }
    Some(page)
}

/// A browse id (+ params) to open.
#[derive(Debug, Clone)]
pub struct BrowseRef {
    pub browse_id: String,
    pub params: Option<String>,
}

fn browse_ref(endpoint: &Value) -> Option<BrowseRef> {
    Some(BrowseRef { browse_id: endpoint["browseId"].as_str()?.to_owned(), params: endpoint["params"].as_str().map(str::to_owned) })
}

/// The page with every song of the artist (behind the songs shelf's title).
pub fn top_songs_ref(body: &Value) -> Option<BrowseRef> {
    let mut found = None;
    walk(body, &mut |record| {
        if found.is_some() {
            return true;
        }
        let Some(shelf) = record.get("musicShelfRenderer") else { return false };
        let title_runs = runs(&shelf["title"]);
        let from_title = title_runs.first().map(|r| &r["navigationEndpoint"]["browseEndpoint"]).filter(|e| e.is_object());
        let endpoint = from_title.unwrap_or(&shelf["bottomEndpoint"]["browseEndpoint"]);
        found = browse_ref(endpoint);
        found.is_some()
    });
    found
}

/// The discography pages behind the album and single carousels' "more" links.
pub fn discography_refs(body: &Value) -> (Option<BrowseRef>, Option<BrowseRef>) {
    let (mut albums, mut singles) = (None, None);
    for (shelf, carousel) in carousels(body) {
        let h = &carousel["header"]["musicCarouselShelfBasicHeaderRenderer"];
        let title_runs = runs(&h["title"]);
        let from_title = title_runs.first().map(|r| &r["navigationEndpoint"]["browseEndpoint"]).filter(|e| e.is_object());
        let endpoint = from_title.unwrap_or(&h["moreContentButton"]["buttonRenderer"]["navigationEndpoint"]["browseEndpoint"]);
        if page_type(endpoint) != Some("MUSIC_PAGE_TYPE_ARTIST_DISCOGRAPHY") {
            continue;
        }
        let slot = if shelf == Shelf::Albums { &mut albums } else { &mut singles };
        if slot.is_none() {
            *slot = browse_ref(endpoint);
        }
    }
    (albums, singles)
}

/// Every release on a discography page.
pub fn map_discography(body: &Value, singles: bool) -> Vec<Release> {
    let mut items: Vec<&Value> = Vec::new();
    walk(body, &mut |record| {
        let Some(grid) = record.get("gridRenderer") else { return false };
        items.extend(arr(&grid["items"]));
        true
    });
    let mut seen = HashSet::new();
    items
        .into_iter()
        .filter_map(|raw| {
            let mut r = release_of(raw)?;
            if singles {
                r.kind = Some(single_kind(raw));
            }
            seen.insert(r.id.clone()).then_some(r)
        })
        .collect()
}

static CHANNEL_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^UC[\w-]{22}$").unwrap());

pub fn channel_id(artist_id: &str, body: &Value) -> Option<String> {
    if let Some(linked) = find_first(body, "subscribeButtonRenderer").and_then(|s| s["channelId"].as_str()) {
        if CHANNEL_ID.is_match(linked) {
            return Some(linked.to_owned());
        }
    }
    CHANNEL_ID.is_match(artist_id).then(|| artist_id.to_owned())
}

/// A channel's uploads (youtube.com), for artists without a songs shelf.
pub fn map_channel_uploads(body: &Value, artist: &Credit) -> Vec<crate::sources::model::Track> {
    use super::thumbnail::video_cover;
    use super::track::parse_duration_ms;
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    walk(body, &mut |record| {
        let Some(lockup) = record.get("lockupViewModel") else { return false };
        let id = lockup["contentId"].as_str().map(str::trim).filter(|s| !s.is_empty());
        let title = lockup["metadata"]["lockupMetadataViewModel"]["title"]["content"].as_str().map(str::trim).filter(|s| !s.is_empty());
        if let (Some(id), Some(title), true) = (id, title, lockup["contentType"] == "LOCKUP_CONTENT_TYPE_VIDEO") {
            if seen.insert(id.to_owned()) {
                let mut duration = 0;
                walk(&lockup["contentImage"], &mut |r| match r.get("thumbnailBadgeViewModel").and_then(|b| b["text"].as_str()).and_then(parse_duration_ms) {
                    Some(ms) => {
                        duration = ms;
                        true
                    }
                    None => false,
                });
                tracks.push(crate::sources::model::Track {
                    id: id.to_owned(),
                    title: title.to_owned(),
                    artists: vec![artist.clone()],
                    duration_ms: duration,
                    cover: Some(video_cover(id)),
                    ..Default::default()
                });
            }
        }
        true
    });
    tracks
}
