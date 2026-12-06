use crate::error::{Error, Result};
use crate::http::client;
use crate::json::arr;
use crate::sources::model::Hit;
use crate::sources::{matching, page, remote, soundcloud, track, ytmusic, RemoteTrack, Source};
use futures_util::{stream, StreamExt};
use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use tauri::{AppHandle, Emitter};

const LIMIT: usize = 5000;
const TIDAL_TOKEN: &str = "CzET4vdadNUFQ5JU";
const SHORT_HOSTS: [&str; 8] =
    ["spotify.link", "deezer.page.link", "link.deezer.com", "vm.tiktok.com", "vt.tiktok.com", "on.soundcloud.com", "tidal.link", "amzn.to"];

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).unwrap()
}

static SPOTIFY: LazyLock<Regex> =
    LazyLock::new(|| re(r"(?:open\.spotify\.com/(?:intl-[a-z-]+/)?(playlist|album|track)/|spotify:(playlist|album|track):)([A-Za-z0-9]{22})"));
static NEXT_DATA: LazyLock<Regex> = LazyLock::new(|| re(r#"(?s)<script id="__NEXT_DATA__" type="application/json">(.+?)</script>"#));
static DEEZER: LazyLock<Regex> = LazyLock::new(|| re(r"deezer\.com/(?:[a-z]{2}(?:-[a-z]{2})?/)?(playlist|album|track)/(\d+)"));
static TIDAL: LazyLock<Regex> = LazyLock::new(|| re(r"tidal\.com/(?:browse/)?(playlist|album|track)/([0-9a-fA-F-]+)"));
static YT_LIST: LazyLock<Regex> = LazyLock::new(|| re(r"[?&]list=([A-Za-z0-9_-]+)"));
static YT_VIDEO: LazyLock<Regex> = LazyLock::new(|| re(r"(?:[?&]v=|youtu\.be/|/shorts/|/live/)([A-Za-z0-9_-]{11})"));
static YT_PLAYER: LazyLock<Regex> = LazyLock::new(|| re(r"(?s)ytInitialPlayerResponse\s*=\s*(\{.+?\});\s*(?:var |</script>)"));
static TIKTOK_MUSIC: LazyLock<Regex> = LazyLock::new(|| re(r#""music":\{[^{}]*?"title":"((?:[^"\\]|\\.)*)"[^{}]*?"authorName":"((?:[^"\\]|\\.)*)""#));
static LD_JSON: LazyLock<Regex> = LazyLock::new(|| re(r#"(?s)<script[^>]*application/ld\+json[^>]*>(.+?)</script>"#));
static APPLE_DATA: LazyLock<Regex> = LazyLock::new(|| re(r#"(?s)<script[^>]*id="serialized-server-data"[^>]*>(.+?)</script>"#));
static META: LazyLock<Regex> = LazyLock::new(|| re(r#"<meta[^>]+(?:property|name)="og:(title|image)"[^>]+content="([^"]*)""#));
static ISO_TIME: LazyLock<Regex> = LazyLock::new(|| re(r"^P(?:\d+D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$"));
static STAMP: LazyLock<Regex> = LazyLock::new(|| re(r"[\[(]?\b(?:\d{1,2}:)?\d{1,2}:\d{2}\b[\])]?"));
static NUMBERING: LazyLock<Regex> = LazyLock::new(|| re(r"^\s*(?:\d{1,4}[.)]\s+|[-•*·]\s*)"));
static DASH: LazyLock<Regex> = LazyLock::new(|| re(r"^(.+?)\s+[-–—|]\s+(.+)$"));

#[derive(Clone)]
struct Wanted {
    title: String,
    artist: String,
    duration_ms: u64,
}

enum Pending {
    Known(Wanted),
    Spotify(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Imported {
    pub name: String,
    pub owner: Option<String>,
    pub cover: Option<String>,
    pub service: String,
    pub tracks: Vec<RemoteTrack>,
    pub missing: Vec<String>,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

struct Listing {
    name: String,
    owner: Option<String>,
    cover: Option<String>,
    service: &'static str,
    pending: Vec<Pending>,
    found: Vec<RemoteTrack>,
}

impl Listing {
    fn new(service: &'static str, name: impl Into<String>) -> Self {
        Self { name: name.into(), owner: None, cover: None, service, pending: Vec::new(), found: Vec::new() }
    }

    fn want(&mut self, title: &str, artist: &str, duration_ms: u64) {
        let title = clean(title);
        if !title.is_empty() && self.pending.len() < LIMIT {
            self.pending.push(Pending::Known(Wanted { title, artist: clean(artist), duration_ms }));
        }
    }
}

fn clean(s: &str) -> String {
    s.replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&#x27;", "'").replace("&lt;", "<").replace("&gt;", ">").trim().to_owned()
}

fn unescape(s: &str) -> String {
    serde_json::from_str(&format!("\"{s}\"")).unwrap_or_else(|_| s.to_owned())
}

fn text(v: &Value) -> Option<&str> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty())
}

fn first_artist(v: &Value) -> String {
    let name = |x: &Value| text(&x["name"]).or_else(|| text(x)).map(str::to_owned);
    match v {
        Value::Array(list) => list.first().and_then(name),
        other => name(other),
    }
    .unwrap_or_default()
}

fn iso_ms(v: &Value) -> u64 {
    let Some(c) = v.as_str().and_then(|s| ISO_TIME.captures(s)) else { return 0 };
    let n = |i: usize| c.get(i).and_then(|m| m.as_str().parse::<f64>().ok()).unwrap_or(0.0);
    ((n(1) * 3600.0 + n(2) * 60.0 + n(3)) * 1000.0) as u64
}

async fn html(url: &str) -> Result<String> {
    Ok(client().get(url).header("accept-language", "en-US,en;q=0.9").send().await?.error_for_status()?.text().await?)
}

async fn json(url: &str) -> Result<Value> {
    Ok(client().get(url).send().await?.error_for_status()?.json().await?)
}

fn meta(page: &str, key: &str) -> Option<String> {
    META.captures_iter(page).find(|c| &c[1] == key).map(|c| clean(&c[2])).filter(|s| !s.is_empty())
}

fn split_line(line: &str) -> Option<(String, String)> {
    let line = NUMBERING.replace(line, "");
    let line = STAMP.replace_all(&line, " ");
    let line = line.trim().trim_matches(|c: char| matches!(c, '-' | '–' | '—' | '|' | ':' | '.')).trim();
    if line.len() < 2 || line.len() > 200 || line.contains("http") {
        return None;
    }
    Some(match DASH.captures(line) {
        Some(c) => (c[2].trim().to_owned(), c[1].trim().to_owned()),
        None => (line.to_owned(), String::new()),
    })
}

fn list_from_text(name: &str, text: &str) -> Listing {
    let mut l = Listing::new("text", name);
    let mut seen = HashSet::new();
    for (title, artist) in text.lines().filter_map(split_line) {
        if seen.insert(format!("{title}|{artist}").to_lowercase()) {
            l.want(&title, &artist, 0);
        }
    }
    l
}

fn spotify_ids(input: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    SPOTIFY
        .captures_iter(input)
        .filter(|c| c.get(1).or(c.get(2)).is_some_and(|k| k.as_str() == "track"))
        .map(|c| c[3].to_owned())
        .filter(|id| seen.insert(id.clone()))
        .collect()
}

async fn spotify_entity(kind: &str, id: &str) -> Result<Value> {
    let page = html(&format!("https://open.spotify.com/embed/{kind}/{id}")).await?;
    let data: Value = serde_json::from_str(&NEXT_DATA.captures(&page).ok_or_else(|| Error::msg("Spotify didn't answer as expected."))?[1])?;
    Ok(data["props"]["pageProps"]["state"]["data"]["entity"].clone())
}

async fn spotify(kind: &str, id: &str) -> Result<Listing> {
    let entity = spotify_entity(kind, id).await?;
    let name = text(&entity["name"]).or_else(|| text(&entity["title"])).ok_or_else(|| Error::not_found("Playlist"))?;
    let mut l = Listing::new("spotify", name);
    l.owner = text(&entity["subtitle"]).map(str::to_owned);
    l.cover = arr(&entity["coverArt"]["sources"]).iter().max_by_key(|s| s["width"].as_u64().unwrap_or(0)).and_then(|s| text(&s["url"])).map(str::to_owned);
    for t in arr(&entity["trackList"]) {
        let artist = t["subtitle"].as_str().unwrap_or("").split(',').next().unwrap_or("");
        l.want(t["title"].as_str().unwrap_or(""), artist, t["duration"].as_u64().unwrap_or(0));
    }
    Ok(l)
}

async fn spotify_track(id: &str) -> Option<Wanted> {
    let e = spotify_entity("track", id).await.ok()?;
    Some(Wanted {
        title: text(&e["name"]).or_else(|| text(&e["title"]))?.to_owned(),
        artist: first_artist(&e["artists"]),
        duration_ms: e["duration"].as_u64().unwrap_or(0),
    })
}

async fn deezer(kind: &str, id: &str) -> Result<Listing> {
    let m = json(&format!("https://api.deezer.com/{kind}/{id}")).await?;
    if m["error"].is_object() {
        return Err(Error::not_found("Deezer page"));
    }
    if kind == "track" {
        let mut l = Listing::new("deezer", m["title"].as_str().unwrap_or("Deezer song"));
        l.want(m["title"].as_str().unwrap_or(""), m["artist"]["name"].as_str().unwrap_or(""), m["duration"].as_u64().unwrap_or(0) * 1000);
        return Ok(l);
    }
    let mut l = Listing::new("deezer", m["title"].as_str().unwrap_or("Deezer"));
    l.owner = text(&m["creator"]["name"]).or_else(|| text(&m["artist"]["name"])).map(str::to_owned);
    l.cover = text(&m["picture_xl"]).or_else(|| text(&m["cover_xl"])).map(str::to_owned);
    let mut next = Some(format!("https://api.deezer.com/{kind}/{id}/tracks?limit=500"));
    while let Some(url) = next.take().filter(|_| l.pending.len() < LIMIT) {
        let page = json(&url).await?;
        for t in arr(&page["data"]) {
            l.want(t["title"].as_str().unwrap_or(""), t["artist"]["name"].as_str().unwrap_or(""), t["duration"].as_u64().unwrap_or(0) * 1000);
        }
        next = text(&page["next"]).map(str::to_owned);
    }
    Ok(l)
}

async fn tidal_get(path: &str, query: &[(&str, String)]) -> Result<Value> {
    Ok(client()
        .get(format!("https://api.tidal.com/v1/{path}"))
        .query(&[("countryCode", "US")])
        .query(query)
        .header("x-tidal-token", TIDAL_TOKEN)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?)
}

fn tidal_image(uuid: Option<&str>) -> Option<String> {
    uuid.map(|u| format!("https://resources.tidal.com/images/{}/640x640.jpg", u.replace('-', "/")))
}

async fn tidal(kind: &str, id: &str) -> Result<Listing> {
    let path = format!("{kind}s/{id}");
    let m = tidal_get(&path, &[]).await?;
    let artist = |t: &Value| text(&t["artist"]["name"]).or_else(|| text(&t["artists"][0]["name"])).unwrap_or("").to_owned();
    if kind == "track" {
        let mut l = Listing::new("tidal", m["title"].as_str().unwrap_or("TIDAL song"));
        l.want(m["title"].as_str().unwrap_or(""), &artist(&m), m["duration"].as_u64().unwrap_or(0) * 1000);
        return Ok(l);
    }
    let mut l = Listing::new("tidal", m["title"].as_str().unwrap_or("TIDAL"));
    l.owner = text(&m["creator"]["name"]).map(str::to_owned).or_else(|| Some(artist(&m)).filter(|a| !a.is_empty()));
    l.cover = tidal_image(text(&m["squareImage"]).or_else(|| text(&m["image"])).or_else(|| text(&m["cover"])));
    let items = if kind == "album" { format!("{path}/tracks") } else { format!("{path}/items") };
    let mut offset = 0;
    loop {
        let page = tidal_get(&items, &[("limit", "100".into()), ("offset", offset.to_string())]).await?;
        let list = arr(&page["items"]);
        for it in list {
            let t = if it["item"].is_object() { &it["item"] } else { it };
            l.want(t["title"].as_str().unwrap_or(""), &artist(t), t["duration"].as_u64().unwrap_or(0) * 1000);
        }
        offset += 100;
        if list.is_empty() || offset >= page["totalNumberOfItems"].as_u64().unwrap_or(0) as usize || l.pending.len() >= LIMIT {
            break;
        }
    }
    Ok(l)
}

async fn youtube(url: &str) -> Result<Listing> {
    if let Some(list) = YT_LIST.captures(url).map(|c| c[1].to_owned()).filter(|l| !l.starts_with("RD")) {
        let p = page(&list).await?;
        let mut l = Listing::new("youtube", p.item.title);
        l.owner = Some(p.item.sub).filter(|s| !s.is_empty());
        l.cover = p.item.cover;
        l.found = p.tracks;
        return Ok(l);
    }
    let video = YT_VIDEO.captures(url).map(|c| c[1].to_owned()).ok_or_else(|| Error::msg("That YouTube link has no video or playlist in it."))?;
    let body = html(&format!("https://www.youtube.com/watch?v={video}&hl=en")).await?;
    let player: Value = YT_PLAYER.captures(&body).and_then(|c| serde_json::from_str(&c[1]).ok()).unwrap_or_default();
    let details = &player["videoDetails"];
    let title = text(&details["title"]).unwrap_or("YouTube video").to_owned();
    let stamped: String = details["shortDescription"].as_str().unwrap_or("").lines().filter(|l| STAMP.is_match(l)).collect::<Vec<_>>().join("\n");
    let mut l = list_from_text(&title, &stamped);
    l.service = "youtube";
    l.owner = text(&details["author"]).map(str::to_owned);
    l.cover = Some(format!("https://i.ytimg.com/vi/{video}/hqdefault.jpg"));
    if l.pending.len() < 2 {
        l.pending.clear();
        l.found.push(track(&format!("yt:{video}")).await?);
    }
    Ok(l)
}

async fn soundcloud_link(url: &str) -> Result<Listing> {
    match soundcloud::resolve_url(url).await?.ok_or_else(|| Error::not_found("SoundCloud page"))? {
        Hit::Track(t) => {
            let mut l = Listing::new("soundcloud", t.title.clone());
            l.found.push(remote(&t, Source::Soundcloud));
            Ok(l)
        }
        Hit::Playlist { id, .. } | Hit::Album { id, .. } => {
            let p = page(&id).await?;
            let mut l = Listing::new("soundcloud", p.item.title);
            l.owner = Some(p.item.sub).filter(|s| !s.is_empty());
            l.cover = p.item.cover;
            l.found = p.tracks;
            Ok(l)
        }
        Hit::Artist { .. } => Err(Error::msg("That's an artist. Paste a playlist, album or song link.")),
    }
}

async fn tiktok(url: &str) -> Result<Listing> {
    let body = html(url).await?;
    let c = TIKTOK_MUSIC.captures(&body).ok_or_else(|| Error::msg("Couldn't find the sound used in that TikTok."))?;
    let (title, author) = (unescape(&c[1]), unescape(&c[2]));
    let mut l = Listing::new("tiktok", format!("TikTok · {title}"));
    l.cover = meta(&body, "image");
    l.want(title.trim_start_matches("original sound - ").trim_start_matches("som original - "), &author, 0);
    Ok(l)
}

fn walk(v: &Value, artist: &str, l: &mut Listing) {
    match v {
        Value::Array(list) => list.iter().for_each(|x| walk(x, artist, l)),
        Value::Object(o) => {
            let by = first_artist(&o.get("byArtist").cloned().unwrap_or_default());
            let artist = if by.is_empty() { artist.to_owned() } else { by };
            let recording = o.get("@type").and_then(Value::as_str) == Some("MusicRecording");
            if let (true, Some(name)) = (recording, o.get("name").and_then(text)) {
                l.want(name, &artist, o.get("duration").map(iso_ms).unwrap_or(0));
                return;
            }
            if let (Some(title), Some(by)) = (o.get("title").and_then(text), o.get("artistName").and_then(text)) {
                l.want(title, by, o.get("duration").and_then(Value::as_u64).unwrap_or(0));
                return;
            }
            o.values().for_each(|x| walk(x, &artist, l));
        }
        _ => {}
    }
}

async fn page_scan(url: &str, service: &'static str) -> Result<Listing> {
    let body = html(url).await?;
    let title = meta(&body, "title").unwrap_or_else(|| "Imported playlist".into());
    let title = [" on Apple Music", " | Amazon Music", " - Amazon Music", " | Bandcamp"].iter().fold(title, |t, s| t.trim_end_matches(s).to_owned());
    let mut l = Listing::new(service, title);
    l.cover = meta(&body, "image");
    for c in APPLE_DATA.captures_iter(&body).chain(LD_JSON.captures_iter(&body)) {
        if let Ok(v) = serde_json::from_str::<Value>(&c[1]) {
            walk(&v, "", &mut l);
        }
        if !l.pending.is_empty() {
            break;
        }
    }
    if l.pending.is_empty() {
        return Err(Error::msg("Glint couldn't read the songs on that page. Copy the song list and paste it here instead."));
    }
    let mut seen = HashSet::new();
    l.pending.retain(|p| match p {
        Pending::Known(w) => seen.insert(format!("{}|{}", w.title, w.artist).to_lowercase()),
        Pending::Spotify(_) => true,
    });
    Ok(l)
}

async fn expand(link: &str) -> String {
    let host = url::Url::parse(link).ok().and_then(|u| u.host_str().map(str::to_owned)).unwrap_or_default();
    if !SHORT_HOSTS.contains(&host.as_str()) {
        return link.to_owned();
    }
    match client().get(link).send().await {
        Ok(res) => res.url().to_string(),
        Err(_) => link.to_owned(),
    }
}

async fn listing(input: &str) -> Result<Listing> {
    let tracks = spotify_ids(input);
    if tracks.len() > 1 {
        let mut l = Listing::new("spotify", "Liked Songs");
        l.pending = tracks.into_iter().take(LIMIT).map(Pending::Spotify).collect();
        return Ok(l);
    }
    let link = input.split_whitespace().find(|w| w.starts_with("http") || w.starts_with("spotify:"));
    let Some(link) = link.filter(|_| input.lines().filter(|l| !l.trim().is_empty()).count() == 1) else {
        let l = list_from_text("Imported songs", input);
        return if l.pending.is_empty() { Err(Error::msg("Paste a playlist link or a list of songs.")) } else { Ok(l) };
    };
    let link = expand(link).await;
    let host = url::Url::parse(&link).ok().and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_owned())).unwrap_or_default();
    if let Some(c) = SPOTIFY.captures(&link) {
        let kind = c.get(1).or(c.get(2)).map(|k| k.as_str()).unwrap_or("track");
        if kind == "track" {
            let mut l = Listing::new("spotify", "Spotify");
            l.pending.push(Pending::Spotify(c[3].to_owned()));
            return Ok(l);
        }
        return spotify(kind, &c[3]).await;
    }
    if let Some(c) = DEEZER.captures(&link) {
        return deezer(&c[1], &c[2]).await;
    }
    if let Some(c) = TIDAL.captures(&link) {
        return tidal(&c[1], &c[2]).await;
    }
    match host.as_str() {
        h if h.ends_with("youtube.com") || h == "youtu.be" => youtube(&link).await,
        h if h.ends_with("soundcloud.com") => soundcloud_link(&link).await,
        h if h.ends_with("tiktok.com") => tiktok(&link).await,
        h if h.ends_with("music.apple.com") => page_scan(&link, "apple").await,
        h if h.contains("amazon.") => page_scan(&link, "amazon").await,
        h if h.ends_with("bandcamp.com") => page_scan(&link, "bandcamp").await,
        _ => page_scan(&link, "web").await,
    }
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
    let need = if want.artist.is_empty() { 1.5 } else { 3.5 };
    let best =
        |list: Vec<RemoteTrack>| list.into_iter().map(|t| (score(want, &t), t)).max_by(|a, b| a.0.total_cmp(&b.0)).filter(|(s, _)| *s >= need).map(|(_, t)| t);
    let yt: Vec<RemoteTrack> = ytmusic::search(&query, true)
        .await
        .unwrap_or_default()
        .iter()
        .filter_map(|h| h.as_track())
        .filter(|t| t.playable())
        .take(8)
        .map(|t| remote(t, Source::Youtube))
        .collect();
    if let Some(t) = best(yt) {
        return Some(t);
    }
    let sc: Vec<RemoteTrack> = soundcloud::search(&query).await.unwrap_or_default().iter().take(8).map(|h| remote(&h.track, Source::Soundcloud)).collect();
    best(sc)
}

async fn resolve(app: &AppHandle, l: Listing) -> Imported {
    let total = l.pending.len();
    let done = Arc::new(AtomicUsize::new(0));
    let _ = app.emit("import:progress", Progress { done: 0, total });
    let found: Vec<(Option<RemoteTrack>, String)> = stream::iter(l.pending)
        .map(|p| {
            let (done, app) = (done.clone(), app.clone());
            async move {
                let want = match p {
                    Pending::Known(w) => Some(w),
                    Pending::Spotify(id) => spotify_track(&id).await,
                };
                let hit = match &want {
                    Some(w) => find(w).await,
                    None => None,
                };
                let n = done.fetch_add(1, Ordering::Relaxed) + 1;
                let _ = app.emit("import:progress", Progress { done: n, total });
                let label =
                    want.map(|w| if w.artist.is_empty() { w.title } else { format!("{} · {}", w.title, w.artist) }).unwrap_or_else(|| "Unknown song".into());
                (hit, label)
            }
        })
        .buffered(24)
        .collect()
        .await;
    let mut seen = HashSet::new();
    let mut tracks: Vec<RemoteTrack> = l.found.into_iter().filter(|t| seen.insert(t.id.clone())).collect();
    let mut missing = Vec::new();
    for (t, label) in found {
        match t {
            Some(t) if seen.insert(t.id.clone()) => tracks.push(t),
            Some(_) => {}
            None => missing.push(label),
        }
    }
    Imported { name: l.name, owner: l.owner, cover: l.cover, service: l.service.into(), tracks, missing }
}

pub async fn import(app: &AppHandle, input: &str) -> Result<Imported> {
    Ok(resolve(app, listing(input.trim()).await?).await)
}

fn column(header: &[String], names: &[&str]) -> Option<usize> {
    header.iter().position(|h| names.iter().any(|n| h.contains(n)))
}

fn csv_row(line: &str) -> Vec<String> {
    let (mut out, mut cur, mut quoted) = (Vec::new(), String::new(), false);
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' if quoted && chars.peek() == Some(&'"') => {
                cur.push('"');
                chars.next();
            }
            '"' => quoted = !quoted,
            ',' | ';' if !quoted => out.push(std::mem::take(&mut cur)),
            _ => cur.push(c),
        }
    }
    out.push(cur);
    out
}

fn from_file(name: &str, ext: &str, body: &str) -> Listing {
    let body = body.trim_start_matches('\u{feff}');
    if ext == "json" {
        let v: Value = serde_json::from_str(body).unwrap_or_default();
        let mut l = Listing::new("spotify", name);
        let items = if v["tracks"].is_array() { arr(&v["tracks"]) } else { arr(&v) };
        let mut seen = HashSet::new();
        for t in items {
            let title = text(&t["track"])
                .or_else(|| text(&t["trackName"]))
                .or_else(|| text(&t["master_metadata_track_name"]))
                .or_else(|| text(&t["title"]))
                .unwrap_or("");
            let artist = text(&t["artist"]).or_else(|| text(&t["artistName"])).or_else(|| text(&t["master_metadata_album_artist_name"])).unwrap_or("");
            if seen.insert(format!("{title}|{artist}").to_lowercase()) {
                l.want(title, artist, 0);
            }
        }
        return l;
    }
    if ext == "csv" {
        let mut lines = body.lines();
        let header: Vec<String> = lines.next().map(csv_row).unwrap_or_default().iter().map(|h| h.to_lowercase()).collect();
        if let Some(ti) = column(&header, &["track name", "title", "song", "name"]) {
            let ai = column(&header, &["artist"]);
            let di = column(&header, &["duration"]);
            let mut l = Listing::new("web", name);
            for row in lines.map(csv_row) {
                let artist = ai.and_then(|i| row.get(i)).map(|a| a.split(',').next().unwrap_or("")).unwrap_or("");
                l.want(row.get(ti).map(String::as_str).unwrap_or(""), artist, di.and_then(|i| row.get(i)).and_then(|d| d.parse().ok()).unwrap_or(0));
            }
            return l;
        }
    }
    let mut l = list_from_text(name, body);
    if l.pending.is_empty() {
        let ids = spotify_ids(body);
        l.service = "spotify";
        l.pending = ids.into_iter().take(LIMIT).map(Pending::Spotify).collect();
    }
    l
}

pub async fn import_file(app: &AppHandle, path: &std::path::Path) -> Result<Imported> {
    let body = std::fs::read_to_string(path)?;
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("Imported songs");
    let name = if stem.eq_ignore_ascii_case("YourLibrary") { "Liked Songs" } else { stem };
    let l = from_file(name, &ext, &body);
    if l.pending.is_empty() {
        return Err(Error::msg("No songs were found in that file."));
    }
    Ok(resolve(app, l).await)
}

#[cfg(test)]
mod tests {
    use super::{from_file, list_from_text, split_line, spotify_ids};

    #[test]
    fn lines() {
        assert_eq!(split_line("03:21 Daft Punk - One More Time"), Some(("One More Time".into(), "Daft Punk".into())));
        assert_eq!(split_line("1. Song Only"), Some(("Song Only".into(), String::new())));
        assert_eq!(list_from_text("x", "A - B\nA - B\n\nC - D").pending.len(), 2);
    }

    #[test]
    fn spotify_links() {
        let copied = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC\nhttps://open.spotify.com/track/7ouMYWpwJ422jRcDASZB7P";
        assert_eq!(spotify_ids(copied).len(), 2);
    }

    #[test]
    fn spotify_export() {
        let body = r#"{"tracks":[{"artist":"Daft Punk","album":"Discovery","track":"One More Time","uri":"spotify:track:0DiWol3AO6WpXZgp0goxAV"}]}"#;
        assert_eq!(from_file("Liked Songs", "json", body).pending.len(), 1);
    }
}
