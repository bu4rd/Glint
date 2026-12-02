//! Song rows (`musicResponsiveListItemRenderer`): title, artists, album, length, artwork.

use super::counts::{is_play_count, plays_of};
use super::text::{artists_of, runs, runs_to_album, text};
use super::thumbnail::{cover, video_cover};
use crate::json::arr;
use crate::sources::model::{Credit, Track};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

/// Does the row (anywhere inside) carry the explicit badge?
pub fn has_explicit_badge(v: &Value) -> bool {
    match v {
        Value::Array(items) => items.iter().any(has_explicit_badge),
        Value::Object(map) => {
            map.get("musicInlineBadgeRenderer").is_some_and(|b| b["icon"]["iconType"] == "MUSIC_EXPLICIT_BADGE") || map.values().any(has_explicit_badge)
        }
        _ => false,
    }
}

/// "3:21" or "1:02:03" → milliseconds.
pub fn parse_duration_ms(value: &str) -> Option<u64> {
    let parts: Vec<&str> = value.trim().split(':').collect();
    if !(2..=3).contains(&parts.len()) || parts.iter().any(|p| p.is_empty() || p.len() > 3 || !p.bytes().all(|b| b.is_ascii_digit())) {
        return None;
    }
    let n: Vec<u64> = parts.iter().map(|p| p.parse().unwrap_or(0)).collect();
    let (seconds, minutes) = (n[n.len() - 1], n[n.len() - 2]);
    let hours = if n.len() == 3 { n[0] } else { 0 };
    if seconds > 59 || (n.len() == 3 && minutes > 59) {
        return None;
    }
    let total = hours * 3600 + minutes * 60 + seconds;
    (total > 0).then_some(total * 1000)
}

pub fn duration_of(runs: &[&Value]) -> u64 {
    runs.iter().find_map(|r| r["text"].as_str().and_then(parse_duration_ms)).unwrap_or(0)
}

fn column<'a>(renderer: &'a Value, key: &str, inner: &str, index: usize) -> &'a Value {
    &arr(&renderer[key]).get(index).unwrap_or(&Value::Null)[inner]["text"]
}

fn flex_runs(renderer: &Value) -> Vec<&Value> {
    (0..arr(&renderer["flexColumns"]).len()).flat_map(|i| runs(column(renderer, "flexColumns", "musicResponsiveListItemFlexColumnRenderer", i))).collect()
}

fn fixed_runs(renderer: &Value) -> Vec<&Value> {
    (0..arr(&renderer["fixedColumns"]).len()).flat_map(|i| runs(column(renderer, "fixedColumns", "musicResponsiveListItemFixedColumnRenderer", i))).collect()
}

fn watch_id(v: &Value) -> Option<String> {
    v["watchEndpoint"]["videoId"].as_str().map(str::to_owned)
}

fn video_id(renderer: &Value, title_run: Option<&&Value>) -> Option<String> {
    if let Some(id) = renderer["playlistItemData"]["videoId"].as_str() {
        return Some(id.to_owned());
    }
    let play = &renderer["overlay"]["musicItemThumbnailOverlayRenderer"]["content"]["musicPlayButtonRenderer"];
    title_run
        .and_then(|r| watch_id(&r["navigationEndpoint"]))
        .or_else(|| watch_id(&play["playNavigationEndpoint"]))
        .or_else(|| watch_id(&renderer["onTap"]))
        .or_else(|| watch_id(&renderer["navigationEndpoint"]))
}

const RESULT_TYPES: [&str; 10] = ["song", "video", "episode", "podcast", "single", "ep", "album", "playlist", "artist", "profile"];
static JOINER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^\s*(?:,|&|and|x|feat\.?|ft\.?)\s*$").unwrap());
static NAME_SPLIT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\s*(?:,|\s&\s)\s*").unwrap());

/// Artists from a row's second column when none are linked ("Song • Artist • 3:21").
pub fn fallback_artists(runs: &[&Value]) -> Vec<Credit> {
    let mut segments: Vec<Vec<&Value>> = vec![vec![]];
    for run in runs {
        if run["text"].as_str().map(str::trim) == Some("\u{2022}") {
            segments.push(vec![]);
        } else {
            segments.last_mut().unwrap().push(run);
        }
    }
    segments.retain(|s| s.iter().any(|r| r["text"].as_str().is_some_and(|t| !t.trim().is_empty())));
    let seg_text = |s: &[&Value]| s.iter().filter_map(|r| r["text"].as_str()).collect::<String>().trim().to_owned();
    if segments.len() > 1 && RESULT_TYPES.contains(&seg_text(&segments[0]).to_lowercase().as_str()) {
        segments.remove(0);
    }
    let Some(segment) = segments.first() else { return vec![Credit::unknown()] };
    let joined = seg_text(segment);
    if parse_duration_ms(&joined).is_some() || is_play_count(&joined) {
        return vec![Credit::unknown()];
    }
    let mut out = Vec::new();
    for run in segment {
        let t = run["text"].as_str().unwrap_or("").trim();
        if t.is_empty() || JOINER.is_match(t) {
            continue;
        }
        let linked = artists_of(&[run]);
        if !linked.is_empty() {
            out.extend(linked);
        } else {
            out.extend(NAME_SPLIT.split(t).map(str::trim).filter(|n| !n.is_empty()).map(|n| Credit::new(None, n)));
        }
    }
    if out.is_empty() {
        vec![Credit::unknown()]
    } else {
        out
    }
}

/// A song row, with `fallback` artists for rows that don't name any (album pages).
pub fn map_track(raw: &Value, fallback: &[Credit]) -> Option<Track> {
    let renderer = if raw["musicResponsiveListItemRenderer"].is_object() { &raw["musicResponsiveListItemRenderer"] } else { raw };
    if !renderer.is_object() {
        return None;
    }
    let title_col = column(renderer, "flexColumns", "musicResponsiveListItemFlexColumnRenderer", 0);
    let title = text(title_col).or_else(|| text(&renderer["title"]))?;
    let title_runs = runs(title_col);
    let id = video_id(renderer, title_runs.first())?;

    let meta = flex_runs(renderer);
    let linked = artists_of(&meta);
    let artists = if !linked.is_empty() {
        linked
    } else if !fallback.is_empty() {
        fallback.to_vec()
    } else {
        fallback_artists(&runs(column(renderer, "flexColumns", "musicResponsiveListItemFlexColumnRenderer", 1)))
    };
    let mut all = meta.clone();
    all.extend(fixed_runs(renderer));
    Some(Track {
        cover: Some(cover(&renderer["thumbnail"], false).unwrap_or_else(|| video_cover(&id))),
        explicit: has_explicit_badge(renderer),
        plays: plays_of(&meta),
        album: runs_to_album(&meta),
        duration_ms: duration_of(&all),
        id,
        title,
        artists,
        ..Default::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn durations() {
        assert_eq!(parse_duration_ms("3:21"), Some(201_000));
        assert_eq!(parse_duration_ms("1:02:03"), Some(3_723_000));
        assert_eq!(parse_duration_ms("3:61"), None);
        assert_eq!(parse_duration_ms("Song"), None);
    }
}
