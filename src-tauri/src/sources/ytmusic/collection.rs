//! Album and playlist pages, and the song lists of any browse page.

use super::text::{only_artists, run_page_type, runs, text, year_of};
use super::thumbnail::cover;
use super::track::map_track;
use crate::json::{find_first, walk};
use crate::sources::model::{AlbumRef, AudioVariant, Collection, Cover, Credit, Track};
use regex::Regex;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

const GREYED_OUT: &str = "MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT";

fn renderer_of(raw: &Value) -> &Value {
    if raw["musicResponsiveListItemRenderer"].is_object() {
        &raw["musicResponsiveListItemRenderer"]
    } else {
        raw
    }
}

/// A greyed out row YouTube Music itself can't play (a track of an album that isn't out yet).
fn is_unplayable(raw: &Value) -> bool {
    let r = renderer_of(raw);
    r["musicItemRendererDisplayPolicy"] == GREYED_OUT && r["menu"].is_null() && !r.to_string().contains("\"watchEndpoint\"")
}

fn audio_variant(raw: &Value) -> Option<AudioVariant> {
    let r = renderer_of(raw);
    if r["musicItemRendererDisplayPolicy"] == GREYED_OUT {
        return (!is_unplayable(r)).then_some(AudioVariant::PremiumOnly);
    }
    r.to_string().contains("\"MUSIC_VIDEO_TYPE_OMV\"").then_some(AudioVariant::MusicVideo)
}

/// Every song row of a browse page. With `mark`, rows are tagged music video / premium / unavailable.
pub fn browse_tracks(body: &Value, fallback: &[Credit], mark: bool) -> Vec<Track> {
    let mut tracks = Vec::new();
    let mut seen = HashSet::new();
    walk(body, &mut |record| {
        let Some(row) = record.get("musicResponsiveListItemRenderer") else { return false };
        let wrapped = serde_json::json!({ "musicResponsiveListItemRenderer": row });
        if let Some(mut track) = map_track(&wrapped, fallback) {
            if seen.insert(track.id.clone()) {
                if mark {
                    track.audio_variant = audio_variant(row);
                    track.unavailable = is_unplayable(row);
                }
                tracks.push(track);
            }
        }
        true
    });
    tracks
}

static TRACK_COUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)([\d,]+)\s+(?:songs?|tracks?)\b").unwrap());

fn track_count(v: &Value) -> Option<u32> {
    let t = text(v)?;
    TRACK_COUNT.captures(&t)?[1].replace(',', "").parse().ok()
}

pub fn microformat_cover(body: &Value, artist: bool) -> Option<Cover> {
    find_first(body, "microformatDataRenderer").and_then(|m| cover(&m["thumbnail"], artist))
}

pub fn map_album(id: &str, body: &Value) -> Option<Collection> {
    let header = find_first(body, "musicResponsiveHeaderRenderer")?;
    let title = text(&header["title"])?;
    let artists = only_artists(&runs(&header["straplineTextOne"]));
    if artists.is_empty() {
        return None;
    }
    let art = cover(&header["thumbnail"], false);
    let tracks = browse_tracks(body, &artists, true)
        .into_iter()
        .map(|mut t| {
            if art.is_some() {
                t.cover = art.clone();
            }
            t.album.get_or_insert_with(|| AlbumRef { id: id.to_owned(), title: title.clone() });
            t
        })
        .collect();
    Some(Collection {
        id: id.to_owned(),
        year: year_of(&header["subtitle"]),
        track_count: track_count(&header["secondSubtitle"]),
        cover: art,
        title,
        artists,
        tracks,
        ..Default::default()
    })
}

static NOISE: LazyLock<Vec<Regex>> = LazyLock::new(|| {
    [r"(?i)^(playlist|плейлист|album|альбом|ep|single|сингл|сборник|радио)$", r"^\d{4}$", r"(?i)^\d+\s*(tracks?|songs?|трек|треков|пісень|пісні)"]
        .iter()
        .map(|p| Regex::new(p).unwrap())
        .collect()
});

fn is_noise(t: &str) -> bool {
    let t = t.trim();
    t.is_empty() || ["•", "-", "—"].contains(&t) || NOISE.iter().any(|r| r.is_match(t))
}

fn parts(v: &Value) -> Vec<String> {
    text(v).unwrap_or_default().split('•').map(|p| p.trim().to_owned()).filter(|p| !p.is_empty()).collect()
}

pub fn map_playlist(id: &str, body: &Value) -> Option<Collection> {
    let header = find_first(body, "musicResponsiveHeaderRenderer")?;
    let title = text(&header["title"])?;
    let mut all_runs = runs(&header["straplineTextOne"]);
    all_runs.extend(runs(&header["subtitle"]));
    let channel = all_runs
        .iter()
        .find(|r| {
            matches!(run_page_type(r), Some("MUSIC_PAGE_TYPE_USER_CHANNEL" | "MUSIC_PAGE_TYPE_ARTIST"))
                && r["text"].as_str().is_some_and(|t| !t.trim().is_empty())
        })
        .and_then(|r| r["text"].as_str())
        .map(|t| t.trim().to_owned());
    let mut all_parts = parts(&header["straplineTextOne"]);
    all_parts.extend(parts(&header["subtitle"]));
    let author = channel.or_else(|| all_parts.iter().find(|p| !is_noise(p)).cloned());
    let rest: Vec<String> = all_parts.into_iter().filter(|p| Some(p) != author.as_ref() && !is_noise(p)).collect();
    let description = text(&header["description"]).or_else(|| (!rest.is_empty()).then(|| rest.join(", ")));
    Some(Collection {
        id: id.to_owned(),
        cover: cover(&header["thumbnail"], false).or_else(|| microformat_cover(body, false)),
        year: year_of(&header["subtitle"]),
        track_count: track_count(&header["secondSubtitle"]),
        tracks: browse_tracks(body, &[], false),
        title,
        author,
        description,
        ..Default::default()
    })
}
