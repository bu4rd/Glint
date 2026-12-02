//! Importing a Spotify playlist or album: its name, owner, cover and songs are read from
//! Spotify's public embed page (no account or key), and each song is matched to the same
//! recording on YouTube Music (else SoundCloud) so it plays in Glint.

use crate::error::{Error, Result};
use crate::http::client;
use crate::json::arr;
use crate::sources::{matching, remote, soundcloud, ytmusic, RemoteTrack, Source};
use futures_util::{stream, StreamExt};
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use tauri::{AppHandle, Emitter};

static LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:open\.spotify\.com/(?:intl-[a-z-]+/)?(playlist|album)/|spotify:(playlist|album):)([A-Za-z0-9]{22})").unwrap());
static NEXT_DATA: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"(?s)<script id="__NEXT_DATA__" type="application/json">(.+?)</script>"#).unwrap());

/// What a Spotify link points at: ("playlist" | "album", id).
pub fn parse_link(url: &str) -> Option<(String, String)> {
    let c = LINK.captures(url)?;
    let kind = c.get(1).or(c.get(2))?.as_str().to_owned();
    Some((kind, c[3].to_owned()))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpotifyImport {
    pub name: String,
    pub owner: Option<String>,
    pub cover: Option<String>,
    pub kind: String,
    pub tracks: Vec<RemoteTrack>,
    /// "Title · Artist" of the songs no match was found for
    pub missing: Vec<String>,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

struct Wanted {
    title: String,
    artist: String,
    duration_ms: u64,
}

fn score(want: &Wanted, got: &RemoteTrack) -> f64 {
    let mut s = matching::score(&want.title, &want.artist, &got.title, &got.artist);
    let diff = (got.duration * 1000.0 - want.duration_ms as f64).abs();
    if want.duration_ms > 0 && got.duration > 0.0 {
        if diff < 4000.0 {
            s += 1.5;
        } else if diff < 10_000.0 {
            s += 0.5;
        } else if diff > 45_000.0 {
            s -= 1.0;
        }
    }
    s
}

async fn find(want: &Wanted) -> Option<RemoteTrack> {
    let query = format!("{} {}", want.title, want.artist);
    let yt: Vec<RemoteTrack> = ytmusic::search(&query, true)
        .await
        .unwrap_or_default()
        .iter()
        .filter_map(|h| h.as_track())
        .filter(|t| t.playable())
        .take(8)
        .map(|t| remote(t, Source::Youtube))
        .collect();
    let best =
        |list: Vec<RemoteTrack>| list.into_iter().map(|t| (score(want, &t), t)).max_by(|a, b| a.0.total_cmp(&b.0)).filter(|(s, _)| *s >= 3.5).map(|(_, t)| t);
    if let Some(t) = best(yt) {
        return Some(t);
    }
    let sc: Vec<RemoteTrack> = soundcloud::search(&query).await.unwrap_or_default().iter().take(8).map(|h| remote(&h.track, Source::Soundcloud)).collect();
    best(sc)
}

pub async fn import(app: &AppHandle, url: &str) -> Result<SpotifyImport> {
    let (kind, id) = parse_link(url).ok_or_else(|| Error::msg("That isn't a Spotify playlist or album link."))?;
    let page = client().get(format!("https://open.spotify.com/embed/{kind}/{id}")).send().await?.error_for_status()?.text().await?;
    let data: Value = serde_json::from_str(&NEXT_DATA.captures(&page).ok_or_else(|| Error::msg("Spotify didn't answer as expected."))?[1])?;
    let entity = &data["props"]["pageProps"]["state"]["data"]["entity"];
    let name = entity["name"].as_str().or_else(|| entity["title"].as_str()).ok_or_else(|| Error::not_found("Playlist"))?.to_owned();
    let cover = arr(&entity["coverArt"]["sources"]).iter().max_by_key(|s| s["width"].as_u64().unwrap_or(0)).and_then(|s| s["url"].as_str()).map(str::to_owned);
    let wanted: Vec<Wanted> = arr(&entity["trackList"])
        .iter()
        .filter_map(|t| {
            Some(Wanted {
                title: t["title"].as_str()?.to_owned(),
                artist: t["subtitle"].as_str().unwrap_or("").split(',').next().unwrap_or("").trim().to_owned(),
                duration_ms: t["duration"].as_u64().unwrap_or(0),
            })
        })
        .collect();
    let total = wanted.len();
    let done = Arc::new(AtomicUsize::new(0));
    let _ = app.emit("spotify:progress", Progress { done: 0, total });
    let found: Vec<(Option<RemoteTrack>, String)> = stream::iter(wanted)
        .map(|w| {
            let (done, app) = (done.clone(), app.clone());
            async move {
                let t = find(&w).await;
                let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                let _ = app.emit("spotify:progress", Progress { done: n, total });
                (t, format!("{} · {}", w.title, w.artist))
            }
        })
        .buffered(6)
        .collect()
        .await;
    let mut seen = std::collections::HashSet::new();
    let mut tracks = Vec::new();
    let mut missing = Vec::new();
    for (t, label) in found {
        match t {
            Some(t) if seen.insert(t.id.clone()) => tracks.push(t),
            Some(_) => {}
            None => missing.push(label),
        }
    }
    Ok(SpotifyImport { name, owner: entity["subtitle"].as_str().filter(|s| !s.is_empty()).map(str::to_owned), cover, kind, tracks, missing })
}

#[cfg(test)]
mod tests {
    use super::parse_link;

    #[test]
    fn links() {
        assert_eq!(
            parse_link("https://open.spotify.com/playlist/3zLp1Jv3qO3gAnXpN6Nj40?si=18bd6dfc4fec4391"),
            Some(("playlist".into(), "3zLp1Jv3qO3gAnXpN6Nj40".into()))
        );
        assert_eq!(parse_link("spotify:album:3zLp1Jv3qO3gAnXpN6Nj40"), Some(("album".into(), "3zLp1Jv3qO3gAnXpN6Nj40".into())));
        assert_eq!(parse_link("https://open.spotify.com/intl-de/playlist/3zLp1Jv3qO3gAnXpN6Nj40").map(|l| l.0), Some("playlist".into()));
        assert_eq!(parse_link("https://example.com"), None);
    }
}
