//! Text "runs" (YouTube's rich text) and the links inside them.

use crate::json::arr;
use crate::sources::model::{AlbumRef, Credit};
use serde_json::Value;

/// The runs of a text object.
pub fn runs(v: &Value) -> Vec<&Value> {
    arr(&v["runs"]).iter().filter(|r| r.is_object()).collect()
}

/// The plain text of a text object (`simpleText` or its runs joined).
pub fn text(v: &Value) -> Option<String> {
    if let Some(simple) = v["simpleText"].as_str().map(str::trim).filter(|s| !s.is_empty()) {
        return Some(simple.to_owned());
    }
    let joined: String = runs(v).iter().filter_map(|r| r["text"].as_str()).collect();
    let joined = joined.trim();
    (!joined.is_empty()).then(|| joined.to_owned())
}

pub fn run_text(run: &Value) -> &str {
    run["text"].as_str().unwrap_or("")
}

/// The browse endpoint a run or renderer links to.
pub fn browse_endpoint(v: &Value) -> &Value {
    &v["navigationEndpoint"]["browseEndpoint"]
}

/// What kind of page a browse endpoint opens (artist, album, playlist…).
pub fn page_type(endpoint: &Value) -> Option<&str> {
    endpoint["browseEndpointContextSupportedConfigs"]["browseEndpointContextMusicConfig"]["pageType"].as_str()
}

pub fn run_page_type(run: &Value) -> Option<&str> {
    page_type(browse_endpoint(run))
}

pub fn is_artist_page(kind: Option<&str>) -> bool {
    matches!(kind, Some("MUSIC_PAGE_TYPE_ARTIST" | "MUSIC_PAGE_TYPE_USER_CHANNEL"))
}

/// The linked artists among runs (by default artist pages and user channels).
pub fn runs_to_artists(runs: &[&Value], accept: impl Fn(Option<&str>) -> bool) -> Vec<Credit> {
    runs.iter()
        .filter_map(|run| {
            let endpoint = browse_endpoint(run);
            let name = run_text(run).trim();
            let id = endpoint["browseId"].as_str()?;
            (accept(page_type(endpoint)) && !name.is_empty()).then(|| Credit::new(Some(id.to_owned()), name))
        })
        .collect()
}

pub fn artists_of(runs: &[&Value]) -> Vec<Credit> {
    runs_to_artists(runs, is_artist_page)
}

pub fn only_artists(runs: &[&Value]) -> Vec<Credit> {
    runs_to_artists(runs, |k| k == Some("MUSIC_PAGE_TYPE_ARTIST"))
}

/// The album a row links to.
pub fn runs_to_album(runs: &[&Value]) -> Option<AlbumRef> {
    let run = runs.iter().find(|r| run_page_type(r) == Some("MUSIC_PAGE_TYPE_ALBUM"))?;
    let id = browse_endpoint(run)["browseId"].as_str()?;
    let title = run["text"].as_str()?;
    Some(AlbumRef { id: id.to_owned(), title: title.to_owned() })
}

/// A four digit year among the runs.
pub fn year_of(v: &Value) -> Option<i32> {
    runs(v).iter().find_map(|r| {
        let t = run_text(r);
        (t.len() == 4 && t.bytes().all(|b| b.is_ascii_digit())).then(|| t.parse().ok()).flatten()
    })
}
