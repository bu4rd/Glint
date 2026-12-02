//! Watch-next queues: a song's radio, and single songs looked up by id.

use super::counts::{is_play_count, plays_of};
use super::text::{artists_of, only_artists, runs, runs_to_album, runs_to_artists, text};
use super::thumbnail::cover;
use super::track::{has_explicit_badge, parse_duration_ms};
use crate::json::arr;
use crate::sources::model::{Credit, Track};
use serde_json::Value;

fn panel(raw: &Value) -> Option<&Value> {
    let p = &raw["playlistPanelVideoRenderer"];
    p.is_object().then_some(p)
}

fn byline(r: &Value) -> &Value {
    ["longBylineText", "shortBylineText", "bylineText"].iter().map(|k| &r[*k]).find(|v| v.is_object()).unwrap_or(&Value::Null)
}

/// The rows of a `next` answer's queue.
pub fn queue_items(response: &Value) -> Vec<&Value> {
    let single = &response["contents"]["singleColumnMusicWatchNextResultsRenderer"];
    for tab in arr(&single["tabbedRenderer"]["watchNextTabbedResultsRenderer"]["tabs"]) {
        let items = arr(&tab["tabRenderer"]["content"]["musicQueueRenderer"]["content"]["playlistPanelRenderer"]["contents"]);
        if !items.is_empty() {
            return items.iter().collect();
        }
    }
    let direct = arr(&single["playlistPanelRenderer"]["contents"]);
    if !direct.is_empty() {
        return direct.iter().collect();
    }
    arr(&response["contents"]["twoColumnWatchNextResults"]["playlist"]["playlist"]["contents"]).iter().collect()
}

/// The queue row of `video_id` (the selected one) in a `next` answer.
pub fn track_item<'a>(response: &'a Value, video_id: &str) -> Option<&'a Value> {
    let items = queue_items(response);
    items
        .iter()
        .find(|i| panel(i).is_some_and(|p| p["selected"] == true))
        .or_else(|| items.iter().find(|i| panel(i).is_some_and(|p| p["videoId"] == video_id)))
        .copied()
}

/// A radio / queue row.
pub fn map_queue_track(raw: &Value) -> Option<Track> {
    let r = panel(raw).unwrap_or(raw);
    let id = r["videoId"].as_str()?.to_owned();
    let title = text(&r["title"])?;
    let by = byline(r);
    let by_runs = runs(by);
    let mut artists = artists_of(&by_runs);
    if artists.is_empty() {
        let name = text(by).map(|t| t.split('•').next().unwrap_or(&t).trim().to_owned()).filter(|t| !t.is_empty());
        artists.push(Credit::new(None, name.unwrap_or_else(|| "Unknown Artist".into())));
    }
    let length = text(&r["lengthText"]).or_else(|| text(&r["duration"])).unwrap_or_default();
    Some(Track {
        album: runs_to_album(&by_runs),
        duration_ms: parse_duration_ms(&length).unwrap_or(0),
        cover: cover(&r["thumbnail"], false),
        explicit: has_explicit_badge(r),
        plays: plays_of(&by_runs),
        id,
        title,
        artists,
        ..Default::default()
    })
}

/// A single song from its queue row, crediting artists over channels.
pub fn map_track_details(raw: &Value) -> Option<Track> {
    let r = panel(raw)?;
    let id = r["videoId"].as_str()?.to_owned();
    let title = text(&r["title"])?;
    let by = byline(r);
    let by_runs = runs(by);
    let mut credited = only_artists(&by_runs);
    if credited.is_empty() {
        credited = runs_to_artists(&by_runs, |k| k == Some("MUSIC_PAGE_TYPE_USER_CHANNEL"));
    }
    if credited.is_empty() {
        let plain = by_runs
            .iter()
            .filter_map(|r| r["text"].as_str().map(str::trim))
            .find(|t| !t.is_empty() && *t != "•" && !(t.len() == 4 && t.bytes().all(|b| b.is_ascii_digit())) && !is_play_count(t))
            .map(str::to_owned)
            .or_else(|| text(by))
            .unwrap_or_else(|| "Unknown Artist".into());
        credited.push(Credit::new(None, plain));
    }
    Some(Track {
        album: runs_to_album(&by_runs),
        duration_ms: parse_duration_ms(&text(&r["lengthText"]).unwrap_or_default()).unwrap_or(0),
        cover: cover(&r["thumbnail"], false),
        explicit: has_explicit_badge(r),
        plays: plays_of(&by_runs),
        id,
        title,
        artists: credited,
        ..Default::default()
    })
}
