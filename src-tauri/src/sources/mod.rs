//! Streaming sources: YouTube Music and SoundCloud, mapped to the plain shapes the UI shows.

pub mod hls;
pub mod lyrics;
pub mod matching;
pub mod model;
pub mod soundcloud;
pub mod spotify;
pub mod ytmusic;

use crate::error::{Error, Result};
use crate::json::trimmed;
use model::{Cover, Credit, Hit, Release, Track};
use regex::Regex;
use serde::Serialize;
use std::collections::HashSet;
use std::sync::LazyLock;
use tauri::AppHandle;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Youtube,
    Soundcloud,
}

/// Which catalogs a search looks in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    #[default]
    All,
    Youtube,
    Soundcloud,
}

pub fn source_of(id: &str) -> Source {
    if id.starts_with("sc:") || id.starts_with("sc_") {
        Source::Soundcloud
    } else {
        Source::Youtube
    }
}

/// A song as the UI receives it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteTrack {
    pub id: String,
    pub source: Source,
    pub title: String,
    pub artist: String,
    pub artist_id: Option<String>,
    pub artists: Vec<Credit>,
    pub album: Option<String>,
    pub album_id: Option<String>,
    /// seconds
    pub duration: f64,
    pub cover: Option<String>,
    pub explicit: bool,
    pub plays: Option<u64>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Artist,
    Album,
    Playlist,
}

/// An artist, album or playlist card.
#[derive(Debug, Clone, Serialize)]
pub struct RemoteItem {
    pub id: String,
    pub source: Source,
    #[serde(rename = "type")]
    pub kind: Kind,
    pub title: String,
    pub sub: String,
    pub cover: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub year: Option<i32>,
}

/// An artist, album or playlist page.
#[derive(Debug, Clone, Serialize)]
pub struct RemotePage {
    #[serde(flatten)]
    pub item: RemoteItem,
    pub tracks: Vec<RemoteTrack>,
    pub albums: Vec<RemoteItem>,
    pub singles: Vec<RemoteItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub verified: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub banner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub listeners: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub followers: Option<u64>,
}

/// A song found from a line of its lyrics, matched to something playable.
#[derive(Debug, Clone, Serialize)]
pub struct LyricMatch {
    pub track: RemoteTrack,
    pub title: String,
    pub artist: String,
    pub cover: Option<String>,
    pub snippet: String,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct SearchAnswer {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyrics: Option<Vec<LyricMatch>>,
    pub tracks: Vec<RemoteTrack>,
    pub artists: Vec<RemoteItem>,
    pub albums: Vec<RemoteItem>,
    pub playlists: Vec<RemoteItem>,
}

fn url_of(c: &Option<Cover>) -> Option<String> {
    c.as_ref().map(|c| c.url.clone())
}

pub fn remote(t: &Track, source: Source) -> RemoteTrack {
    let main = t.artists.first();
    RemoteTrack {
        id: if source == Source::Youtube { format!("yt:{}", t.id) } else { t.id.clone() },
        source,
        title: t.title.clone(),
        artist: if t.artists.is_empty() { "Unknown artist".into() } else { t.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ") },
        artist_id: main.and_then(|a| a.id.clone()),
        artists: t.artists.clone(),
        album: t.album.as_ref().map(|a| a.title.clone()),
        album_id: t.album.as_ref().map(|a| a.id.clone()),
        duration: t.duration_ms as f64 / 1000.0,
        cover: url_of(&t.cover),
        explicit: t.explicit,
        plays: t.plays,
    }
}

fn remotes(list: &[Track], source: Source) -> Vec<RemoteTrack> {
    list.iter().filter(|t| t.playable()).map(|t| remote(t, source)).collect()
}

fn item_of(hit: &Hit, source: Source) -> Option<RemoteItem> {
    Some(match hit {
        Hit::Track(_) => return None,
        Hit::Artist { id, name, cover } => {
            RemoteItem { id: id.clone(), source, kind: Kind::Artist, title: name.clone(), sub: "Artist".into(), cover: url_of(cover), year: None }
        }
        Hit::Album { id, title, artists, year, cover } => {
            let names = artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
            let sub = [Some(names).filter(|n| !n.is_empty()), year.map(|y| y.to_string())].into_iter().flatten().collect::<Vec<_>>().join(" · ");
            RemoteItem { id: id.clone(), source, kind: Kind::Album, title: title.clone(), sub, cover: url_of(cover), year: *year }
        }
        Hit::Playlist { id, title, author, cover } => RemoteItem {
            id: id.clone(),
            source,
            kind: Kind::Playlist,
            title: title.clone(),
            sub: author.as_ref().map(|a| format!("Playlist · {a}")).unwrap_or_else(|| "Playlist".into()),
            cover: url_of(cover),
            year: None,
        },
    })
}

fn collect(hits: &[Hit], source: Source) -> SearchAnswer {
    let mut out = SearchAnswer::default();
    for hit in hits {
        match hit {
            Hit::Track(t) if t.playable() => out.tracks.push(remote(t, source)),
            Hit::Track(_) => {}
            other => {
                if let Some(item) = item_of(other, source) {
                    match item.kind {
                        Kind::Artist => out.artists.push(item),
                        Kind::Album => out.albums.push(item),
                        Kind::Playlist => out.playlists.push(item),
                    }
                }
            }
        }
    }
    out
}

fn release_item(r: &Release, source: Source, fallback_kind: &str) -> RemoteItem {
    let label = r.year.map(|y| y.to_string()).unwrap_or_else(|| r.kind.unwrap_or(fallback_kind).to_owned());
    RemoteItem { id: r.id.clone(), source, kind: Kind::Album, title: r.title.clone(), sub: label, cover: url_of(&r.cover), year: r.year }
}

static YT_VIDEO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:youtube\.com/(?:watch\?(?:.*&)?v=|shorts/|embed/)|youtu\.be/|music\.youtube\.com/watch\?(?:.*&)?v=)([\w-]{11})").unwrap());
static YT_LIST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[?&]list=([\w-]+)").unwrap());

async fn search_soundcloud(q: &str) -> SearchAnswer {
    let (hits, (users, sets)) = tokio::join!(soundcloud::search(q), soundcloud::search_people_and_sets(q));
    let mut out = SearchAnswer { tracks: hits.unwrap_or_default().iter().map(|h| remote(&h.track, Source::Soundcloud)).collect(), ..Default::default() };
    for u in &users {
        if let Some(id) = u["id"].as_u64() {
            out.artists.push(RemoteItem {
                id: soundcloud::user_id(id),
                source: Source::Soundcloud,
                kind: Kind::Artist,
                title: trimmed(&u["username"]).unwrap_or_default(),
                sub: "Artist".into(),
                cover: url_of(&soundcloud::cover(&u["avatar_url"])),
                year: None,
            });
        }
    }
    for s in &sets {
        let Some(id) = s["id"].as_u64() else { continue };
        let set_type = s["set_type"].as_str().unwrap_or("");
        let album = s["is_album"] == true || ["album", "ep", "single"].contains(&set_type);
        let owner = trimmed(&s["user"]["username"]).unwrap_or_default();
        let item = RemoteItem {
            id: soundcloud::playlist_id(id),
            source: Source::Soundcloud,
            kind: if album { Kind::Album } else { Kind::Playlist },
            title: trimmed(&s["title"]).unwrap_or_default(),
            sub: format!("{} · {owner}", if album { "Album" } else { "Playlist" }),
            cover: url_of(&soundcloud::cover(&s["artwork_url"]).or_else(|| soundcloud::cover(&s["user"]["avatar_url"]))),
            year: None,
        };
        if album {
            out.albums.push(item);
        } else {
            out.playlists.push(item);
        }
    }
    out
}

/// Interleave the sources so neither drowns the other.
fn merge<T>(lists: Vec<Vec<T>>) -> Vec<T> {
    let mut iters: Vec<_> = lists.into_iter().map(Vec::into_iter).collect();
    let mut out = Vec::new();
    loop {
        let before = out.len();
        for it in &mut iters {
            if let Some(x) = it.next() {
                out.push(x);
            }
        }
        if out.len() == before {
            return out;
        }
    }
}

/// A search, or what a pasted YouTube / SoundCloud link points at.
pub async fn search(query: &str, scope: Scope) -> Result<SearchAnswer> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(SearchAnswer::default());
    }
    if soundcloud::is_url(q) {
        let hit = soundcloud::resolve_url(q).await?;
        return Ok(collect(&hit.into_iter().collect::<Vec<_>>(), Source::Soundcloud));
    }
    if let Some(video) = YT_VIDEO.captures(q).map(|c| c[1].to_owned()) {
        let t = ytmusic::track(&video).await?;
        return Ok(SearchAnswer { tracks: vec![remote(&t, Source::Youtube)], ..Default::default() });
    }
    if let (Some(list), true) = (YT_LIST.captures(q).map(|c| c[1].to_owned()), q.contains("youtu")) {
        let p = ytmusic::playlist(&list).await?;
        let sub = p.author.as_ref().map(|a| format!("Playlist · {a}")).unwrap_or_else(|| "Playlist".into());
        return Ok(SearchAnswer {
            playlists: vec![RemoteItem { id: p.id, source: Source::Youtube, kind: Kind::Playlist, title: p.title, sub, cover: url_of(&p.cover), year: None }],
            ..Default::default()
        });
    }
    let yt = async {
        if scope == Scope::Soundcloud {
            return None;
        }
        let (songs, all) = tokio::join!(ytmusic::search(q, true), ytmusic::search(q, false));
        let mut out = collect(&all.unwrap_or_default(), Source::Youtube);
        let mut seen: HashSet<String> = out.tracks.iter().map(|t| t.id.clone()).collect();
        for t in songs.unwrap_or_default().iter().filter_map(Hit::as_track) {
            if t.playable() && seen.insert(format!("yt:{}", t.id)) {
                out.tracks.push(remote(t, Source::Youtube));
            }
        }
        Some(out)
    };
    let sc = async { (scope != Scope::Youtube).then(|| search_soundcloud(q)) };
    let (yt, sc) = tokio::join!(yt, async {
        match sc.await {
            Some(f) => Some(f.await),
            None => None,
        }
    });
    let parts: Vec<SearchAnswer> = yt.into_iter().chain(sc).collect();
    let mut tracks = Vec::new();
    let mut artists = Vec::new();
    let mut albums = Vec::new();
    let mut playlists = Vec::new();
    for p in parts {
        tracks.push(p.tracks);
        artists.push(p.artists);
        albums.push(p.albums);
        playlists.push(p.playlists);
    }
    Ok(SearchAnswer { lyrics: None, tracks: merge(tracks), artists: merge(artists), albums: merge(albums), playlists: merge(playlists) })
}

/// A search that also understands lyrics: a query that reads like a line of a song is looked up
/// on Genius at the same time, and the songs found are matched to playable tracks and put first.
pub async fn smart_search(app: &AppHandle, query: &str, scope: Scope) -> Result<SearchAnswer> {
    let q = query.trim();
    let is_link = q.starts_with("http") || q.contains("youtu") || q.contains("soundcloud.com");
    let (answer, hits) = tokio::join!(search(q, scope), async {
        if !is_link && lyrics::looks_like_lyrics(q) {
            lyrics::search(app, q).await
        } else {
            vec![]
        }
    });
    let mut answer = answer?;
    let good: Vec<_> = hits.into_iter().filter(|h| h.score >= 0.5).take(3).collect();
    if good.is_empty() {
        return Ok(answer);
    }
    let found = futures_util::future::join_all(good.iter().map(|h| playable_for(h, &answer.tracks, scope))).await;
    let mut seen = HashSet::new();
    let matches: Vec<LyricMatch> = found.into_iter().flatten().filter(|m| seen.insert(m.track.id.clone())).collect();
    if matches.is_empty() {
        return Ok(answer);
    }
    let first: HashSet<String> = matches.iter().map(|m| m.track.id.clone()).collect();
    let mut tracks: Vec<RemoteTrack> = matches.iter().map(|m| m.track.clone()).collect();
    tracks.extend(answer.tracks.into_iter().filter(|t| !first.contains(&t.id)));
    answer.tracks = tracks;
    answer.lyrics = Some(matches);
    Ok(answer)
}

fn best_of(hit: &lyrics::LyricHit, list: &[RemoteTrack]) -> Option<(RemoteTrack, f64)> {
    list.iter().map(|t| (t.clone(), matching::score(&hit.title, &hit.artist, &t.title, &t.artist))).max_by(|a, b| a.1.total_cmp(&b.1))
}

async fn playable_for(hit: &lyrics::LyricHit, known: &[RemoteTrack], scope: Scope) -> Option<LyricMatch> {
    let allowed = |t: &RemoteTrack| scope == Scope::All || (scope == Scope::Youtube) == (t.source == Source::Youtube);
    let known: Vec<RemoteTrack> = known.iter().filter(|t| allowed(t)).cloned().collect();
    let mut pick = best_of(hit, &known);
    if pick.as_ref().is_none_or(|(_, s)| *s < 4.0) {
        let more = search(&format!("{} {}", hit.title, hit.artist), scope).await.ok()?;
        let more: Vec<RemoteTrack> = more.tracks.into_iter().take(8).collect();
        if let Some(found) = best_of(hit, &more) {
            if pick.as_ref().is_none_or(|(_, s)| found.1 > *s) {
                pick = Some(found);
            }
        }
    }
    let (track, s) = pick?;
    (s >= 3.5).then(|| LyricMatch { track, title: hit.title.clone(), artist: hit.artist.clone(), cover: hit.cover.clone(), snippet: hit.snippet.clone() })
}

fn count(n: u64) -> String {
    let f = |v: f64, suffix: &str| {
        let s = format!("{v:.1}");
        format!("{}{suffix}", s.strip_suffix(".0").unwrap_or(&s))
    };
    if n >= 1_000_000 {
        f(n as f64 / 1e6, "M")
    } else if n >= 1_000 {
        f(n as f64 / 1e3, "K")
    } else {
        n.to_string()
    }
}

static YT_ARTIST: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(UC|MPLA|FEmusic_library_privately_owned_artist)").unwrap());

/// An artist, album or playlist page.
pub async fn page(id: &str) -> Result<RemotePage> {
    let source = source_of(id);
    let is_artist = if source == Source::Soundcloud { soundcloud::parse_user_id(id).is_some() } else { YT_ARTIST.is_match(id) };
    if is_artist {
        let a = if source == Source::Soundcloud { soundcloud::artist(id).await? } else { ytmusic::artist(id).await? };
        let sub = [a.monthly_listeners.clone(), a.followers.map(|f| format!("{} followers", count(f)))].into_iter().flatten().collect::<Vec<_>>().join(" · ");
        return Ok(RemotePage {
            item: RemoteItem {
                id: id.to_owned(),
                source,
                kind: Kind::Artist,
                title: a.name,
                sub: if sub.is_empty() { "Artist".into() } else { sub },
                cover: url_of(&a.cover),
                year: None,
            },
            tracks: remotes(&a.tracks, source),
            albums: a.albums.iter().map(|r| release_item(r, source, "Album")).collect(),
            singles: a.singles.iter().map(|r| release_item(r, source, "Single")).collect(),
            description: a.bio,
            verified: Some(a.verified),
            banner: a.banner,
            listeners: a.monthly_listeners,
            followers: a.followers,
        });
    }
    let is_album = source == Source::Youtube && (id.starts_with("MPRE") || ytmusic::is_album_playlist_id(id));
    if is_album {
        let a = ytmusic::album(id).await?;
        let names = a.artists.iter().map(|x| x.name.as_str()).collect::<Vec<_>>().join(", ");
        let sub = [Some(names).filter(|n| !n.is_empty()), a.year.map(|y| y.to_string())].into_iter().flatten().collect::<Vec<_>>().join(" · ");
        let cover = url_of(&a.cover);
        let tracks = remotes(&a.tracks, source)
            .into_iter()
            .map(|mut t| {
                t.album.get_or_insert_with(|| a.title.clone());
                t.album_id.get_or_insert_with(|| a.id.clone());
                if t.cover.is_none() {
                    t.cover = cover.clone();
                }
                t
            })
            .collect();
        return Ok(RemotePage {
            item: RemoteItem { id: id.to_owned(), source, kind: Kind::Album, title: a.title, sub, cover, year: a.year },
            tracks,
            albums: vec![],
            singles: vec![],
            description: None,
            verified: None,
            banner: None,
            listeners: None,
            followers: None,
        });
    }
    if source == Source::Soundcloud && soundcloud::parse_playlist_id(id).is_none() {
        return Err(Error::msg("Unknown SoundCloud page"));
    }
    let p = if source == Source::Soundcloud { soundcloud::set(id).await? } else { ytmusic::playlist(id).await? };
    let sub = [p.author.clone(), p.track_count.map(|n| format!("{n} songs"))].into_iter().flatten().collect::<Vec<_>>().join(" · ");
    let cover = url_of(&p.cover);
    let tracks = remotes(&p.tracks, source)
        .into_iter()
        .map(|mut t| {
            if t.cover.is_none() {
                t.cover = cover.clone();
            }
            t
        })
        .collect();
    Ok(RemotePage {
        item: RemoteItem {
            id: id.to_owned(),
            source,
            kind: Kind::Playlist,
            title: p.title,
            sub: if sub.is_empty() { "Playlist".into() } else { sub },
            cover,
            year: p.year,
        },
        tracks,
        albums: vec![],
        singles: vec![],
        description: p.description,
        verified: None,
        banner: None,
        listeners: None,
        followers: None,
    })
}

/// One song by id (`yt:…` / `sc:…`), for links that open it.
pub async fn track(id: &str) -> Result<RemoteTrack> {
    match id.strip_prefix("yt:") {
        Some(video) => Ok(remote(&ytmusic::track(video).await?, Source::Youtube)),
        None => Ok(remote(&soundcloud::track(id).await?, Source::Soundcloud)),
    }
}

/// Songs like `id`: the song's own radio.
pub async fn radio(id: &str, k: usize) -> Result<Vec<RemoteTrack>> {
    let source = source_of(id);
    let list = match source {
        Source::Soundcloud => soundcloud::radio(id, k).await?,
        Source::Youtube => ytmusic::radio(id.trim_start_matches("yt:"), k).await?,
    };
    Ok(remotes(&list, source).into_iter().filter(|t| t.id != id).collect())
}

/// The plain song (YouTube Music's audio track, not the music video) about `length` seconds long.
/// Lyrics are timed to it, so the player can line them up with a longer video.
pub async fn song_version(title: &str, artist: &str, length: f64, not: &str) -> Option<String> {
    let hits = ytmusic::search(&format!("{title} {artist}"), true).await.ok()?;
    hits.iter()
        .filter_map(Hit::as_track)
        .filter(|t| t.playable() && t.audio_variant != Some(model::AudioVariant::MusicVideo))
        .map(|t| remote(t, Source::Youtube))
        .filter(|t| t.id != not && t.duration > 0.0 && (t.duration - length).abs() <= 3.0)
        .map(|t| {
            let s = matching::score(title, artist, &t.title, &t.artist);
            (t, s)
        })
        .filter(|(_, s)| *s >= 4.0)
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .map(|(t, _)| t.id)
}
