//! Sharing playlists and songs: a small web server inside Glint with a page per share, an
//! embeddable card (`/embed/p/…`) with 30 s previews, oEmbed and Open Graph tags for link
//! previews. "Save on Glint" / "Play on Glint" go back to the app through `glint://share/<id>`.
//! Shares are snapshots kept in the data folder (`shares.json`).

use crate::error::{Error, Result};
use crate::{library, media, paths};
use axum::extract::{Path, Query};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use parking_lot::Mutex;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, LazyLock};
use tauri::{AppHandle, Emitter};

const PORT: u16 = 47711;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareTrack {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub artist: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub album: Option<String>,
    #[serde(default)]
    pub duration: f64,
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub explicit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Share {
    pub id: String,
    pub kind: String,
    pub created_at: u64,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<String>,
    #[serde(default)]
    pub avatar: Option<String>,
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub banner: Option<String>,
    pub color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    pub tracks: Vec<ShareTrack>,
}

static SHARES: LazyLock<Mutex<HashMap<String, Share>>> =
    LazyLock::new(|| Mutex::new(std::fs::read_to_string(paths::data("shares.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()));
static BASE: LazyLock<Mutex<String>> = LazyLock::new(|| Mutex::new(format!("http://localhost:{PORT}")));

fn base() -> String {
    BASE.lock().clone()
}

fn persist() {
    if let Ok(json) = serde_json::to_vec(&*SHARES.lock()) {
        let _ = std::fs::write(paths::data("shares.json"), json);
    }
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}

fn fmt(s: f64) -> String {
    if s <= 0.0 {
        return String::new();
    }
    format!("{:02}:{:02}", (s / 60.0) as u64, (s % 60.0) as u64)
}

/// Pictures the page may show: the app's own (served here) and the music services' artwork.
fn img(u: &Option<String>) -> Option<String> {
    let u = u.as_deref()?;
    if let Some(rest) = u.strip_prefix("glint-media://") {
        let (kind, name) = rest.split_once('/')?;
        if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_') {
            return None;
        }
        return match kind {
            "image" => Some(format!("{}/img/{name}", base())),
            "cover" => Some(format!("{}/cover/{name}", base())),
            _ => None,
        };
    }
    u.starts_with("https://").then(|| u.to_owned())
}

const FONTS: &[(&str, &str, &str)] = &[
    ("jakarta", "Plus+Jakarta+Sans:wght@400..800", "'Plus Jakarta Sans'"),
    ("serif", "Playfair+Display:wght@400..900", "'Playfair Display', serif"),
    ("grotesk", "Space+Grotesk:wght@400..700", "'Space Grotesk'"),
    ("wide", "Unbounded:wght@400..800", "'Unbounded'"),
    ("mono", "JetBrains+Mono:wght@400..800", "'JetBrains Mono', monospace"),
    ("pixel", "Pixelify+Sans:wght@400..700", "'Pixelify Sans'"),
    ("hand", "Caveat:wght@400..700", "'Caveat', cursive"),
];

fn font(id: &Option<String>) -> (&'static str, &'static str) {
    let f = FONTS.iter().find(|f| Some(f.0) == id.as_deref()).unwrap_or(&FONTS[0]);
    (f.1, f.2)
}

const LOGO: &str = r#"<svg viewBox="384 384 470 420" aria-hidden="true"><path fill="currentColor" d="M632 388 L636 446 C641 494 672 522 722 522 L800 522 A48 48 0 0 1 848 570 L752 570 C686 570 636 616 636 690 L635 800 L630 800 C620 724 608 667 540 667 L440 667 A48.5 48.5 0 0 1 432 570 C536 558 604 532 619 460 Z"/></svg>"#;

const CSS: &str = include_str!("share/card.css");
const PAGE_CSS: &str = include_str!("share/page.css");
const SCRIPT: &str = include_str!("share/card.js");

fn card(s: &Share) -> String {
    let b = base();
    let covers: Vec<String> = s.tracks.iter().filter_map(|t| img(&t.cover)).collect();
    let art = match img(&s.cover) {
        Some(c) => format!(r#"<img class="cover" src="{}" alt="">"#, esc(&c)),
        None if covers.len() >= 4 => {
            format!(r#"<div class="cover mosaic">{}</div>"#, covers[..4].iter().map(|c| format!(r#"<img src="{}" alt="">"#, esc(c))).collect::<String>())
        }
        None => match covers.first() {
            Some(c) => format!(r#"<img class="cover" src="{}" alt="">"#, esc(c)),
            None => format!(r#"<div class="cover empty">{LOGO}</div>"#),
        },
    };
    let single = s.kind == "track";
    let first = s.tracks.first();
    let sub =
        if single { first.map(|t| t.artist.clone()).unwrap_or_default() } else { s.owner.clone().filter(|o| !o.is_empty()).unwrap_or_else(|| "Glint".into()) };
    let title = if single { first.map(|t| t.title.clone()).unwrap_or_else(|| s.title.clone()) } else { s.title.clone() };
    let avatar = if !single { img(&s.avatar).map(|a| format!(r#"<img src="{}" alt="">"#, esc(&a))).unwrap_or_default() } else { String::new() };
    let rows: String = s
        .tracks
        .iter()
        .enumerate()
        .map(|(i, t)| {
            format!(
                r#"<li data-i="{i}"><span class="n">{}</span><span class="tt"><b>{}</b><small>{}{}</small></span><span class="d">{}</span></li>"#,
                i + 1,
                esc(&t.title),
                if t.explicit { r#"<i class="e">E</i>"# } else { "" },
                esc(&t.artist),
                fmt(t.duration)
            )
        })
        .collect();
    let banner = img(&s.banner).map(|u| format!("--banner:url('{}')", esc(&u))).unwrap_or_default();
    let nav = if single {
        String::new()
    } else {
        r#"<button class="ic" id="prev" aria-label="Previous"><svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM9.5 12L19 5v14z"/></svg></button><button class="ic" id="next" aria-label="Next"><svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM14.5 12L5 19V5z"/></svg></button>"#.to_owned()
    };
    format!(
        r#"<div class="card{single_class}" style="--c:{color};{banner}">
  <div class="top">{art}
    <div class="info">
      <a class="brand" href="{b}/p/{id}" target="_blank" title="Glint">{LOGO}</a>
      <h1 style="font-family:{family}">{title}</h1>
      <p class="sub">{avatar}{sub}</p>
      <a class="save" href="glint://share/{id}"><span class="plus">+</span>Save on Glint</a>
      <div class="controls"><span class="badge">Preview</span><span class="grow"></span>{nav}
        <button class="ic" id="more" aria-label="More"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button>
        <button class="play" id="play" aria-label="Play"><svg class="pl" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg><svg class="pa" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button>
      </div>
    </div>
  </div>
  <div class="bar"><i id="prog"></i></div>
  {list}
  <div class="menu" id="menu" hidden>
    <button class="x" id="close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    <div class="opts">
      <a href="glint://share/{id}?play=1">{LOGO}Play on Glint</a>
      <a href="glint://share/{id}"><span class="plus">+</span>Save on Glint</a>
      <button id="copy"><svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg><span id="copied">Copy link</span></button>
    </div>
    <p class="foot">Glint · {kind}</p>
  </div>
  <audio id="audio" preload="none"></audio>
</div>"#,
        single_class = if single { " single" } else { "" },
        color = esc(&s.color),
        id = esc(&s.id),
        family = font(&s.font).1,
        title = esc(&title),
        sub = esc(&sub),
        list = if single { String::new() } else { format!(r#"<ol class="list">{rows}</ol>"#) },
        kind = if single { "Song" } else { "Playlist" },
    )
}

fn head(s: &Share, embed: bool) -> String {
    let b = base();
    let n = s.tracks.len();
    let single = s.kind == "track";
    let desc = if single {
        format!("Song · {}", s.tracks.first().map(|t| t.artist.as_str()).unwrap_or(""))
    } else {
        format!(
            "Playlist · {} · {n} song{}{}",
            s.owner.as_deref().filter(|o| !o.is_empty()).unwrap_or("Glint"),
            if n == 1 { "" } else { "s" },
            s.description.as_ref().map(|d| format!(" · {d}")).unwrap_or_default()
        )
    };
    let image = img(&s.cover).or_else(|| s.tracks.iter().find_map(|t| img(&t.cover)));
    let title = if single { s.tracks.first().map(|t| t.title.clone()).unwrap_or_else(|| s.title.clone()) } else { s.title.clone() };
    let extra_font = s.font.as_deref().filter(|f| *f != "jakarta").map(|_| format!("&family={}", font(&s.font).0)).unwrap_or_default();
    let og_image = image.map(|i| format!(r#"<meta property="og:image" content="{0}"><meta name="twitter:image" content="{0}">"#, esc(&i))).unwrap_or_default();
    let page_url = format!("{b}/p/{}", s.id);
    let oembed: String = url::form_urlencoded::byte_serialize(page_url.as_bytes()).collect();
    // no-referrer: YouTube / Google artwork servers refuse images requested with a referrer
    format!(
        r#"<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>{title} · Glint</title>
<meta name="theme-color" content="{color}">
<meta property="og:site_name" content="Glint"><meta property="og:type" content="{og_type}">
<meta property="og:title" content="{title}"><meta property="og:description" content="{desc}">
{og_image}
<meta property="og:url" content="{page}">
<meta name="twitter:card" content="player"><meta name="twitter:player" content="{b}/embed/p/{id}"><meta name="twitter:player:width" content="456"><meta name="twitter:player:height" content="352">
<link rel="alternate" type="application/json+oembed" href="{b}/oembed?url={oembed}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400..800{extra_font}&display=swap">
<style>{CSS}{tail}</style>"#,
        title = esc(&title),
        color = esc(&s.color),
        og_type = if single { "music.song" } else { "music.playlist" },
        desc = esc(&desc),
        page = esc(&page_url),
        id = esc(&s.id),
        tail = if embed { "body{background:transparent}" } else { PAGE_CSS },
    )
}

fn page(s: &Share, embed: bool) -> String {
    let b = base();
    let body = if embed {
        card(s)
    } else {
        format!(
            r#"<header>{LOGO}glint</header><main>{}</main><p class="hint">Embed it anywhere: <code>&lt;iframe src="{b}/embed/p/{}" width="100%" height="352" frameborder="0" allow="autoplay; clipboard-write"&gt;&lt;/iframe&gt;</code></p>"#,
            card(s),
            esc(&s.id)
        )
    };
    let tracks =
        serde_json::to_string(&s.tracks.iter().map(|t| json!({ "id": t.id, "kind": t.kind })).collect::<Vec<_>>()).unwrap_or_default().replace('<', "\\u003c");
    let script = SCRIPT.replace("__TRACKS__", &tracks).replace("__BASE__", &b).replace("__ID__", &s.id);
    format!(r#"<!doctype html><html lang="en"><head>{}</head><body>{body}<script>{script}</script></body></html>"#, head(s, embed))
}

const NOT_FOUND: &str = r#"<!doctype html><meta charset="utf-8"><title>Not found · Glint</title><style>body{margin:0;display:grid;place-items:center;height:100vh;background:#0a0a0c;color:#fff;font:600 16px system-ui}</style><p>This share doesn't exist (any more).</p>"#;

fn not_found() -> Response {
    (StatusCode::NOT_FOUND, Html(NOT_FOUND)).into_response()
}

async fn share_page(Path(id): Path<String>) -> Response {
    match SHARES.lock().get(&id) {
        Some(s) => Html(page(s, false)).into_response(),
        None => not_found(),
    }
}

async fn embed_page(Path(id): Path<String>) -> Response {
    match SHARES.lock().get(&id) {
        Some(s) => Html(page(s, true)).into_response(),
        None => not_found(),
    }
}

async fn oembed(Query(q): Query<HashMap<String, String>>) -> Response {
    let id = q.get("url").and_then(|u| u.split("/p/").nth(1)).map(|s| s.trim_end_matches('/').to_owned());
    let Some(s) = id.and_then(|id| SHARES.lock().get(&id).cloned()) else { return (StatusCode::NOT_FOUND, axum::Json(json!({}))).into_response() };
    let b = base();
    axum::Json(json!({
        "type": "rich",
        "version": "1.0",
        "provider_name": "Glint",
        "title": s.title,
        "author_name": s.owner.clone().unwrap_or_else(|| "Glint".into()),
        "thumbnail_url": img(&s.cover).or_else(|| s.tracks.iter().find_map(|t| img(&t.cover))),
        "width": 456,
        "height": 352,
        "html": format!(r#"<iframe src="{b}/embed/p/{}" width="100%" height="352" frameborder="0" allow="autoplay; clipboard-write" loading="lazy"></iframe>"#, s.id),
    }))
    .into_response()
}

async fn picture(Path((kind, name)): Path<(String, String)>) -> Response {
    let dir = match kind.as_str() {
        "img" if library::is_image_name(&name) => library::image_dir(),
        "cover" if library::is_cover_name(&name) => library::cover_dir(),
        _ => return not_found(),
    };
    match std::fs::read(dir.join(&name)) {
        Ok(bytes) => {
            let mime = if name.ends_with(".png") {
                "image/png"
            } else if name.ends_with(".gif") {
                "image/gif"
            } else if name.ends_with(".webp") {
                "image/webp"
            } else {
                "image/jpeg"
            };
            ([(header::CONTENT_TYPE, mime), (header::CACHE_CONTROL, "max-age=86400")], bytes).into_response()
        }
        Err(_) => not_found(),
    }
}

/// Song previews for the share card's player.
async fn preview(Path(id): Path<String>, headers: HeaderMap) -> Response {
    let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok()).map(str::to_owned);
    let m = media::stream(&id, range.as_deref()).await;
    let mut res = Response::builder()
        .status(m.status)
        .header(header::CONTENT_TYPE, m.mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    for (k, v) in m.headers {
        res = res.header(k, v);
    }
    res.body(axum::body::Body::from(m.body)).unwrap_or_else(|_| not_found())
}

/// Starts the server (the next free port from 47711 up).
pub fn start() {
    tauri::async_runtime::spawn(async {
        let app = Router::new()
            .route("/p/{id}", get(share_page))
            .route("/t/{id}", get(share_page))
            .route("/embed/p/{id}", get(embed_page))
            .route("/embed/t/{id}", get(embed_page))
            .route("/oembed", get(oembed))
            .route("/stream/{id}", get(preview))
            .route("/{kind}/{name}", get(picture))
            .fallback(|| async { not_found() })
            .with_state(Arc::new(()));
        for port in PORT..PORT + 10 {
            if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
                *BASE.lock() = format!("http://localhost:{port}");
                let _ = axum::serve(listener, app).await;
                return;
            }
        }
        log::error!("share server: no free port");
    });
}

#[derive(Debug, Deserialize)]
pub struct NewShare {
    kind: String,
    title: Option<String>,
    description: Option<String>,
    owner: Option<String>,
    avatar: Option<String>,
    cover: Option<String>,
    banner: Option<String>,
    color: Option<String>,
    font: Option<String>,
    tracks: Vec<ShareTrack>,
}

#[derive(Serialize)]
pub struct Created {
    id: String,
    url: String,
    embed: String,
}

static COLOR: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"(?i)^(#[0-9a-f]{3,8}|hsl\([\d\s.%]+\))$").unwrap());

pub fn create(raw: NewShare) -> Result<Created> {
    if raw.kind != "playlist" && raw.kind != "track" {
        return Err(Error::msg("invalid share"));
    }
    let mut id_bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut id_bytes);
    use base64::Engine;
    let id = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(id_bytes);
    let cut = |s: String, n: usize| s.chars().take(n).collect::<String>();
    let share = Share {
        id: id.clone(),
        kind: raw.kind,
        created_at: chrono::Utc::now().timestamp_millis() as u64,
        title: cut(raw.title.unwrap_or_else(|| "Playlist".into()), 120),
        description: raw.description.map(|d| cut(d, 300)),
        owner: raw.owner.map(|o| cut(o, 40)),
        avatar: raw.avatar,
        cover: raw.cover,
        banner: raw.banner,
        color: raw.color.filter(|c| COLOR.is_match(c)).unwrap_or_else(|| "#3a3a44".into()),
        font: raw.font,
        tracks: raw
            .tracks
            .into_iter()
            .take(500)
            .map(|t| ShareTrack { title: cut(t.title, 200), artist: cut(t.artist, 200), album: t.album.map(|a| cut(a, 200)), ..t })
            .collect(),
    };
    SHARES.lock().insert(id.clone(), share);
    persist();
    let b = base();
    Ok(Created { url: format!("{b}/p/{id}"), embed: format!("{b}/embed/p/{id}"), id })
}

/// `glint://share/<id>[?play=1]` from a share page: save or play it in the app.
pub fn open(app: &AppHandle, id: &str, play: bool) {
    if let Some(s) = SHARES.lock().get(id).cloned() {
        let _ = app.emit("glint:share", json!({ "share": s, "play": play }));
    }
}

#[allow(dead_code)]
fn _value(_: Value) {}
