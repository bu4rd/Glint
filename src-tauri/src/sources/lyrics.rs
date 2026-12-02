//! Genius: finding a song from a line of its lyrics, and the words of songs LRCLIB doesn't know.
//! Genius only answers real browsers, so its requests run in a hidden page on genius.com.

use crate::error::Result;
use crate::sources::matching::{core_title, normalize, overlap, score};
use crate::web::{self, Page};
use parking_lot::Mutex;
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::Duration;
use tauri::AppHandle;

const GENIUS: Page = Page { label: "genius", url: "https://genius.com/robots.txt", user_agent: None, script: None };

async fn genius(app: &AppHandle, url: &str, accept: &str) -> Result<String> {
    let expr = format!(
        "fetch({url:?}, {{ headers: {{ accept: {accept:?} }} }}).then(r => r.ok ? r.text() : Promise.reject(new Error('Genius answered HTTP ' + r.status)))"
    );
    web::run(app, &GENIUS, &expr, Duration::from_secs(20)).await?.text()
}

/// A song whose lyrics contain what was typed.
#[derive(Debug, Clone)]
pub struct LyricHit {
    pub title: String,
    pub artist: String,
    pub cover: Option<String>,
    pub snippet: String,
    /// how much of what was typed is in the snippet, 0..1
    pub score: f64,
    pub views: u64,
}

/// Does this read like a line of lyrics rather than a title?
pub fn looks_like_lyrics(q: &str) -> bool {
    normalize(q).split(' ').filter(|w| !w.is_empty()).count() >= 4
}

static SEARCHES: LazyLock<Mutex<HashMap<String, Vec<LyricHit>>>> = LazyLock::new(Default::default);

pub async fn search(app: &AppHandle, query: &str) -> Vec<LyricHit> {
    let key = normalize(query);
    if let Some(hit) = SEARCHES.lock().get(&key) {
        return hit.clone();
    }
    let url = format!("https://genius.com/api/search/lyric?per_page=5&q={}", urlencode(query));
    let hits = match genius(app, &url, "application/json").await.and_then(|t| Ok(serde_json::from_str::<Value>(&t)?)) {
        Ok(body) => parse_hits(&body, query),
        Err(e) => {
            log::warn!("lyrics search: {e}");
            return vec![];
        }
    };
    let mut cache = SEARCHES.lock();
    if cache.len() > 100 {
        cache.clear();
    }
    cache.insert(key, hits.clone());
    hits
}

fn parse_hits(body: &Value, query: &str) -> Vec<LyricHit> {
    let sections = crate::json::arr(&body["response"]["sections"]);
    let hits = sections.iter().find(|s| s["type"] == "lyric").map(|s| crate::json::arr(&s["hits"])).unwrap_or(&[]);
    let mut out: Vec<LyricHit> = hits
        .iter()
        .filter_map(|h| {
            let r = &h["result"];
            let title = r["title"].as_str()?.trim().to_owned();
            let artist = r["primary_artist"]["name"].as_str().or_else(|| r["artist_names"].as_str())?.trim().to_owned();
            if title.is_empty() || artist.is_empty() || artist.to_lowercase().starts_with("genius") {
                return None;
            }
            let lower = title.to_lowercase();
            if ["translation", "übersetzung", "traduc"].iter().any(|w| lower.contains(w)) {
                return None;
            }
            let snippet = h["highlights"][0]["value"].as_str().unwrap_or("").trim().to_owned();
            let medley = title.contains('/') || lower.contains("medley") || lower.contains("mashup");
            Some(LyricHit {
                cover: r["song_art_image_thumbnail_url"].as_str().or_else(|| r["header_image_thumbnail_url"].as_str()).map(str::to_owned),
                score: overlap(query, &snippet) - if medley { 0.3 } else { 0.0 },
                views: r["stats"]["pageviews"].as_u64().unwrap_or(0),
                title,
                artist,
                snippet,
            })
        })
        .collect();
    // equally good matches: the better known song first
    out.sort_by(|a, b| ((b.score * 5.0).round() as i64).cmp(&((a.score * 5.0).round() as i64)).then(b.views.cmp(&a.views)));
    out
}

static LYRICS: LazyLock<Mutex<HashMap<String, Option<String>>>> = LazyLock::new(Default::default);

/// The plain words of a song from Genius, or `None`.
pub async fn words(app: &AppHandle, title: &str, artist: &str) -> Result<Option<String>> {
    let key = format!("{}|{}", normalize(title), normalize(artist));
    if let Some(hit) = LYRICS.lock().get(&key) {
        return Ok(hit.clone());
    }
    let q = format!("{} {artist}", core_title(title));
    let body: Value =
        serde_json::from_str(&genius(app, &format!("https://genius.com/api/search/song?per_page=10&q={}", urlencode(&q)), "application/json").await?)?;
    let sections = crate::json::arr(&body["response"]["sections"]);
    let hits = sections.iter().find(|s| s["type"] == "song").map(|s| crate::json::arr(&s["hits"])).unwrap_or(&[]);
    let best = hits
        .iter()
        .map(|h| &h["result"])
        .filter(|r| {
            r["url"].is_string() && r["lyrics_state"] == "complete" && !r["primary_artist"]["name"].as_str().unwrap_or("").to_lowercase().starts_with("genius")
        })
        .map(|r| {
            let got_artist = r["artist_names"].as_str().or_else(|| r["primary_artist"]["name"].as_str()).unwrap_or("");
            (r, score(title, artist, r["title"].as_str().unwrap_or(""), got_artist))
        })
        .max_by(|a, b| a.1.total_cmp(&b.1));
    let found = match best {
        Some((r, s)) if s >= 3.5 => {
            let html = genius(app, r["url"].as_str().unwrap_or_default(), "text/html").await?;
            extract(&html)
        }
        _ => None,
    };
    LYRICS.lock().insert(key, found.clone());
    Ok(found)
}

static DIV: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<(/?)div\b[^>]*>").unwrap());
static HEADER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?s)<div[^>]*data-exclude-from-selection="true"[^>]*>.*?</div>\s*</div>"#).unwrap());
static BR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)<br\s*/?>").unwrap());
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"<[^>]+>").unwrap());
static BLANKS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n{3,}").unwrap());
static ENTITY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)&(#x[0-9a-f]+|#\d+|[a-z]+);").unwrap());
static TITLE_LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[^\n\[]*?\bLyrics(?:\n|$)").unwrap());

fn decode(s: &str) -> String {
    ENTITY
        .replace_all(s, |c: &regex::Captures| {
            let e = &c[1];
            let decoded = if let Some(hex) = e.strip_prefix("#x").or_else(|| e.strip_prefix("#X")) {
                u32::from_str_radix(hex, 16).ok().and_then(char::from_u32)
            } else if let Some(dec) = e.strip_prefix('#') {
                dec.parse().ok().and_then(char::from_u32)
            } else {
                match e.to_lowercase().as_str() {
                    "amp" => Some('&'),
                    "lt" => Some('<'),
                    "gt" => Some('>'),
                    "quot" => Some('"'),
                    "apos" => Some('\''),
                    "nbsp" => Some(' '),
                    _ => None,
                }
            };
            decoded.map(String::from).unwrap_or_else(|| c[0].to_owned())
        })
        .into_owned()
}

/// The text of every `data-lyrics-container` on a Genius song page.
fn extract(html: &str) -> Option<String> {
    let mut parts = Vec::new();
    let mut from = 0;
    while let Some(at) = html[from..].find("data-lyrics-container=\"true\"").map(|i| i + from) {
        let start = html[at..].find('>').map(|i| at + i + 1)?;
        let mut depth = 1;
        let mut end = html.len();
        for m in DIV.captures_iter(&html[start..]) {
            depth += if &m[1] == "/" { -1 } else { 1 };
            if depth == 0 {
                end = start + m.get(0).unwrap().start();
                break;
            }
        }
        let fragment = HEADER.replace_all(&html[start..end], "");
        let text = decode(&TAG.replace_all(&BR.replace_all(&fragment, "\n"), ""));
        let text = text.lines().map(str::trim).collect::<Vec<_>>().join("\n");
        parts.push(BLANKS.replace_all(&text, "\n\n").trim().to_owned());
        from = end;
    }
    let mut lyrics = parts.into_iter().filter(|p| !p.is_empty()).collect::<Vec<_>>().join("\n\n");
    // the page header Genius puts in front: "<Title> Lyrics" and a "… Read More" blurb
    match lyrics.find("Read More") {
        Some(i) if i < 800 => lyrics = lyrics[i + "Read More".len()..].to_owned(),
        _ => lyrics = TITLE_LINE.replace(&lyrics, "").into_owned(),
    }
    let lyrics = lyrics.trim().to_owned();
    (!lyrics.is_empty()).then_some(lyrics)
}

fn urlencode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}
