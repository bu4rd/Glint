//! Search answers: the top result card, song rows and artist / album / playlist rows.

use super::counts::{is_play_count, plays_of};
use super::text::{artists_of, browse_endpoint, only_artists, page_type, runs, runs_to_album, text, year_of};
use super::thumbnail::cover;
use super::track::{duration_of, has_explicit_badge, map_track, parse_duration_ms};
use crate::json::arr;
use crate::sources::model::{Credit, Hit, Track};
use serde_json::Value;
use std::collections::HashSet;

/// The endpoint of `kind` (browse / watch) a card links to, wherever the card keeps it.
fn card_endpoint<'a>(card: &'a Value, title_run: Option<&&'a Value>, kind: &str, id_key: &str) -> Option<&'a Value> {
    let mut candidates: Vec<&Value> = vec![&card["onTap"]];
    if let Some(run) = title_run {
        candidates.push(&run["navigationEndpoint"]);
    }
    candidates.push(&card["navigationEndpoint"]);
    candidates.push(&card["thumbnailOverlay"]["musicItemThumbnailOverlayRenderer"]["content"]["musicPlayButtonRenderer"]["playNavigationEndpoint"]);
    for button in arr(&card["buttons"]) {
        let b = &button["buttonRenderer"];
        candidates.push(&b["command"]);
        candidates.push(&b["navigationEndpoint"]);
    }
    candidates.into_iter().map(|c| &c[kind]).find(|e| e[id_key].is_string())
}

fn plain_subtitle_artist(subtitle: &[&Value]) -> Vec<Credit> {
    subtitle
        .iter()
        .filter_map(|r| r["text"].as_str().map(str::trim))
        .find(|t| {
            !t.is_empty()
                && *t != "•"
                && !["video", "song", "episode"].contains(&t.to_lowercase().as_str())
                && !is_play_count(t)
                && !t.to_lowercase().contains("monthly")
                && parse_duration_ms(t).is_none()
        })
        .map(|t| vec![Credit::new(None, t)])
        .unwrap_or_default()
}

/// The "top result" card of a search.
pub fn map_card(raw: &Value) -> Option<Hit> {
    let card = if raw["musicCardShelfRenderer"].is_object() {
        &raw["musicCardShelfRenderer"]
    } else if raw["title"].is_object() && (raw["onTap"].is_object() || raw["buttons"].is_array()) {
        raw
    } else {
        return None;
    };
    let title_runs = runs(&card["title"]);
    let title = text(&card["title"])?;
    let browse = card_endpoint(card, title_runs.first(), "browseEndpoint", "browseId");
    let watch = card_endpoint(card, title_runs.first(), "watchEndpoint", "videoId");
    let kind = browse.and_then(page_type);
    let browse_id = browse.and_then(|b| b["browseId"].as_str()).map(str::to_owned);
    let subtitle = runs(&card["subtitle"]);
    let is_artist = kind == Some("MUSIC_PAGE_TYPE_ARTIST");
    let art = cover(&card["thumbnail"], is_artist);

    match (kind, browse_id) {
        (Some("MUSIC_PAGE_TYPE_ARTIST"), Some(id)) => return Some(Hit::Artist { id, name: title, cover: art }),
        (Some("MUSIC_PAGE_TYPE_ALBUM"), Some(id)) => {
            return Some(Hit::Album { id, title, artists: only_artists(&subtitle), year: year_of(&card["subtitle"]), cover: art })
        }
        (Some("MUSIC_PAGE_TYPE_PLAYLIST"), Some(id)) => {
            let author = subtitle.iter().filter_map(|r| r["text"].as_str().map(str::trim)).find(|t| !t.is_empty()).map(str::to_owned);
            return Some(Hit::Playlist { id, title, author, cover: art });
        }
        _ => {}
    }
    let video = watch?["videoId"].as_str()?.to_owned();
    let linked = artists_of(&subtitle);
    let mut artists = if linked.is_empty() { plain_subtitle_artist(&subtitle) } else { linked };
    if artists.is_empty() {
        artists.push(Credit::new(None, "Unknown"));
    }
    Some(Hit::Track(Track {
        id: video,
        title,
        artists,
        album: runs_to_album(&subtitle),
        duration_ms: duration_of(&subtitle),
        cover: art,
        explicit: has_explicit_badge(card),
        plays: plays_of(&subtitle),
        ..Default::default()
    }))
}

/// An artist / album / playlist row.
fn map_list_row(raw: &Value) -> Option<Hit> {
    let renderer = &raw["musicResponsiveListItemRenderer"];
    if !renderer.is_object() {
        return None;
    }
    let endpoint = browse_endpoint(renderer);
    let col = |i: usize| &arr(&renderer["flexColumns"]).get(i).unwrap_or(&Value::Null)["musicResponsiveListItemFlexColumnRenderer"]["text"];
    let title = text(col(0))?;
    let id = endpoint["browseId"].as_str()?.to_owned();
    let meta = runs(col(1));
    match page_type(endpoint) {
        Some("MUSIC_PAGE_TYPE_ARTIST") => Some(Hit::Artist { id, name: title, cover: cover(&renderer["thumbnail"], true) }),
        Some("MUSIC_PAGE_TYPE_ALBUM") => {
            let year = meta.iter().find_map(|r| {
                let t = r["text"].as_str()?;
                (t.len() == 4 && t.bytes().all(|b| b.is_ascii_digit())).then(|| t.parse().ok()).flatten()
            });
            Some(Hit::Album { id, title, artists: only_artists(&meta), year, cover: cover(&renderer["thumbnail"], false) })
        }
        Some("MUSIC_PAGE_TYPE_PLAYLIST") => {
            let author = meta.iter().filter_map(|r| r["text"].as_str().map(str::trim)).find(|t| !t.is_empty()).map(str::to_owned);
            Some(Hit::Playlist { id, title, author, cover: cover(&renderer["thumbnail"], false) })
        }
        _ => None,
    }
}

pub fn map_result(raw: &Value, fallback: &[Credit]) -> Option<Hit> {
    map_card(raw).or_else(|| map_track(raw, fallback).map(Hit::Track)).or_else(|| map_list_row(raw))
}

fn card_artists(card: Option<&Hit>) -> Vec<Credit> {
    match card {
        Some(Hit::Artist { id, name, .. }) => vec![Credit::new(Some(id.clone()), name.clone())],
        Some(Hit::Track(t)) => t.artists.clone(),
        Some(Hit::Album { artists, .. }) => artists.clone(),
        _ => vec![],
    }
}

/// Every hit of a search answer's first page, in page order, without repeats.
pub fn map_search(response: &Value) -> Vec<Hit> {
    let sections = &response["contents"]["tabbedSearchResultsRenderer"]["tabs"][0]["tabRenderer"]["content"]["sectionListRenderer"]["contents"];
    let mut entries: Vec<(&Value, Vec<Credit>)> = Vec::new();
    for section in arr(sections) {
        let card = &section["musicCardShelfRenderer"];
        if card.is_object() {
            let mapped = map_card(&serde_json::json!({ "musicCardShelfRenderer": card }));
            let artists = card_artists(mapped.as_ref());
            entries.push((card, vec![]));
            entries.extend(arr(&card["contents"]).iter().map(|i| (i, artists.clone())));
        } else if let Some(items) = section["musicShelfRenderer"]["contents"].as_array() {
            entries.extend(items.iter().map(|i| (i, vec![])));
        } else {
            entries.extend(arr(&section["itemSectionRenderer"]["contents"]).iter().map(|i| (i, vec![])));
        }
    }
    let mut seen = HashSet::new();
    entries.into_iter().filter_map(|(item, fallback)| map_result(item, &fallback)).filter(|hit| seen.insert(hit.key())).collect()
}
