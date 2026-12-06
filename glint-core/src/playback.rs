use crate::cache;
use crate::error::{Error, Result};
use crate::http::client;
use crate::sources::{self, matching, soundcloud, ytmusic, RemoteTrack, Source};
use crate::youtube;
use parking_lot::Mutex;
use regex::Regex;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use ytmusic::client::{request, Profile};

#[derive(Clone)]
pub enum Resolved {
    Url { url: String, mime: String, user_agent: Option<&'static str>, expires: Instant },
    Bytes { bytes: Arc<Vec<u8>>, mime: String },
}

static SAVER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn set_saver(on: bool) {
    SAVER.store(on, std::sync::atomic::Ordering::Relaxed);
}

pub fn saver() -> bool {
    SAVER.load(std::sync::atomic::Ordering::Relaxed)
}

const PROFILES: [Profile; 2] = [
    Profile {
        name: "ANDROID_VR",
        version: "1.65.10",
        id: "28",
        origin: "https://www.youtube.com",
        user_agent: Some("com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip"),
        ua_in_context: true,
        extra: &[("osName", "Android"), ("osVersion", "12L"), ("deviceMake", "Oculus"), ("deviceModel", "Quest 3"), ("androidSdkVersion", "32")],
    },
    Profile {
        name: "VISIONOS",
        version: "1.02",
        id: "101",
        origin: "https://www.youtube.com",
        user_agent: Some("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"),
        ua_in_context: true,
        extra: &[("osName", "visionOS"), ("osVersion", "26.5.23O471"), ("deviceMake", "Apple"), ("deviceModel", "RealityDevice17,1")],
    },
];

static PREFERRED: AtomicUsize = AtomicUsize::new(1);

static EXPIRE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[?&]expire=(\d+)").unwrap());

async fn youtube(video_id: &str) -> Result<Resolved> {
    let first = PREFERRED.load(Ordering::Relaxed);
    let mut errors = Vec::new();
    for i in [first, 1 - first] {
        let profile = &PROFILES[i];
        let attempt: Result<Resolved> = async {
            let body = request("player", json!({ "videoId": video_id, "contentCheckOk": true, "racyCheckOk": true }), profile).await?;
            let status = body["playabilityStatus"]["status"].as_str().unwrap_or("OK");
            if status != "OK" {
                return Err(Error::msg(body["playabilityStatus"]["reason"].as_str().unwrap_or(status).to_owned()));
            }
            let audio: Vec<&Value> = crate::json::arr(&body["streamingData"]["adaptiveFormats"])
                .iter()
                .filter(|f| f["mimeType"].as_str().is_some_and(|m| m.starts_with("audio/")) && f["url"].is_string())
                .collect();

            let saver = saver();
            let order: &[u64] = match (cfg!(target_os = "ios"), saver) {
                (true, true) => &[139, 140],
                (true, false) => &[140, 139],
                (false, true) => &[250, 249, 139, 251, 140],
                (false, false) => &[251, 140, 250, 249, 139],
            };
            let pick = order
                .iter()
                .find_map(|itag| audio.iter().find(|f| f["itag"] == *itag))
                .or_else(|| audio.iter().filter(|f| !cfg!(target_os = "ios") || f["mimeType"].as_str().is_some_and(|m| m.starts_with("audio/mp4"))).max_by_key(|f| f["bitrate"].as_u64().unwrap_or(0)))
                .ok_or_else(|| Error::msg("no direct audio formats"))?;
            let url = pick["url"].as_str().unwrap_or_default().to_owned();

            let probe = client()
                .get(&url)
                .header("range", "bytes=0-1")
                .header("user-agent", profile.user_agent.unwrap_or_default())
                .timeout(Duration::from_secs(8))
                .send()
                .await?;
            if !probe.status().is_success() {
                return Err(Error::msg(format!("stream refused (HTTP {})", probe.status().as_u16())));
            }
            PREFERRED.store(i, Ordering::Relaxed);
            let now = chrono::Utc::now().timestamp() as u64;
            let expires_at = EXPIRE.captures(&url).and_then(|c| c[1].parse::<u64>().ok()).filter(|e| *e > now + 60);
            let ttl = expires_at.map(|e| Duration::from_secs(e - now - 60)).unwrap_or(Duration::from_secs(3 * 3600));
            let mime = pick["mimeType"].as_str().unwrap_or("audio/webm").split(';').next().unwrap_or("audio/webm").to_owned();
            Ok(Resolved::Url { url, mime, user_agent: profile.user_agent, expires: Instant::now() + ttl })
        }
        .await;
        match attempt {
            Ok(r) => return Ok(r),
            Err(e) => errors.push(format!("{}: {e}", profile.name)),
        }
    }
    Err(Error::msg(format!("YouTube playback failed ({})", errors.join("; "))))
}

async fn youtube_any(video_id: &str) -> Result<Resolved> {
    let err = match youtube(video_id).await {
        Ok(r) => return Ok(r),
        Err(e) => e,
    };
    let message = err.to_string().to_lowercase();
    if youtube::auth::is_signed_in() && ["sign in", "age", "login"].iter().any(|w| message.contains(w)) {
        match crate::host::signed_in_audio(video_id).await {
            Ok((bytes, mime)) => {
                log::info!("yt:{video_id} played with the YouTube account");
                return Ok(Resolved::Bytes { bytes: Arc::new(bytes), mime });
            }
            Err(e) => log::warn!("signed-in playback: {e}"),
        }
    }
    let info = ytmusic::track(video_id).await.map_err(|_| Error::msg(err.to_string()))?;
    let (title, artist) = (info.title.clone(), info.artists.first().map(|a| a.name.clone()).unwrap_or_default());
    let rank = |list: Vec<RemoteTrack>| -> Vec<RemoteTrack> {
        let mut scored: Vec<(RemoteTrack, f64)> = list
            .into_iter()
            .filter(|t| t.id != format!("yt:{video_id}"))
            .map(|t| {
                let mut s = matching::score(&title, &artist, &t.title, &t.artist);
                if info.duration_ms > 0 && t.duration > 0.0 && ((t.duration * 1000.0) - info.duration_ms as f64).abs() < 8000.0 {
                    s += 1.0;
                }
                (t, s)
            })
            .filter(|(_, s)| *s >= 4.0)
            .collect();
        scored.sort_by(|a, b| b.1.total_cmp(&a.1));
        scored.into_iter().take(3).map(|(t, _)| t).collect()
    };
    let query = format!("{title} {artist}");
    let yt: Vec<RemoteTrack> = ytmusic::search(&query, true)
        .await
        .unwrap_or_default()
        .iter()
        .filter_map(|h| h.as_track())
        .filter(|t| t.playable())
        .map(|t| sources::remote(t, Source::Youtube))
        .collect();
    for t in rank(yt) {
        if let Ok(r) = youtube(&t.id[3..]).await {
            log::info!("yt:{video_id} won't play ({err}), playing {} instead", t.id);
            return Ok(r);
        }
    }
    let sc: Vec<RemoteTrack> = soundcloud::search(&query).await.unwrap_or_default().iter().map(|h| sources::remote(&h.track, Source::Soundcloud)).collect();
    for t in rank(sc) {
        if let Ok(r) = soundcloud_only(&t.id).await {
            log::info!("yt:{video_id} won't play ({err}), playing {} instead", t.id);
            return Ok(r);
        }
    }
    Err(err)
}

async fn soundcloud_only(id: &str) -> Result<Resolved> {
    Ok(match soundcloud::stream::resolve(id).await? {
        soundcloud::stream::Stream::Url { url, mime, expires_in_secs } => {
            Resolved::Url { url, mime, user_agent: None, expires: Instant::now() + Duration::from_secs(expires_in_secs.saturating_sub(30)) }
        }
        soundcloud::stream::Stream::Bytes { bytes, mime } => Resolved::Bytes { bytes: Arc::new(bytes), mime },
    })
}

static UPLOAD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(.+?)\s+[-–—]\s+(.+)$").unwrap());

async fn soundcloud_any(id: &str) -> Result<Resolved> {
    let err = match soundcloud_only(id).await {
        Ok(r) => return Ok(r),
        Err(e) => e,
    };
    let t = soundcloud::track(id).await.map_err(|_| Error::msg(err.to_string()))?;
    let uploader = t.artists.first().map(|a| a.name.clone()).unwrap_or_default();
    let (artist, title) = UPLOAD.captures(&t.title).map(|c| (c[1].to_owned(), c[2].to_owned())).unwrap_or((uploader, t.title.clone()));
    let found = ytmusic::search(&format!("{title} {artist}"), true).await.unwrap_or_default();
    let twin = found
        .iter()
        .filter_map(|h| h.as_track())
        .filter(|r| r.playable())
        .map(|r| {
            let mut s = matching::score(&title, &artist, &r.title, &r.artists.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", "));
            if t.duration_ms > 0 && r.duration_ms > 0 && t.duration_ms.abs_diff(r.duration_ms) < 8000 {
                s += 1.0;
            }
            (r.id.clone(), s)
        })
        .max_by(|a, b| a.1.total_cmp(&b.1))
        .filter(|(_, s)| *s >= 3.5);
    match twin {
        Some((video, _)) => {
            log::info!("{id} is not playable on SoundCloud ({err}), playing yt:{video} instead");
            youtube(&video).await
        }
        None => Err(err),
    }
}

static RESOLVED: LazyLock<Mutex<HashMap<String, Resolved>>> = LazyLock::new(Default::default);
static LOCKS: LazyLock<Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(Default::default);
static FAILURES: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);

static PLAYABLE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(yt:[\w-]{11}|sc:\d+)$").unwrap());

pub fn is_playable_id(id: &str) -> bool {
    PLAYABLE_ID.is_match(id)
}

fn fresh(r: &Resolved) -> bool {
    match r {
        Resolved::Url { expires, .. } => *expires > Instant::now(),
        Resolved::Bytes { .. } => true,
    }
}

pub async fn resolve(id: &str, refresh: bool) -> Result<Resolved> {
    if !refresh {
        if let Some(r) = RESOLVED.lock().get(id).filter(|r| fresh(r)) {
            return Ok(r.clone());
        }
    }
    let lock = LOCKS.lock().entry(id.to_owned()).or_default().clone();
    let _guard = lock.lock().await;
    if !refresh {
        if let Some(r) = RESOLVED.lock().get(id).filter(|r| fresh(r)) {
            return Ok(r.clone());
        }
    }
    let result = match id.strip_prefix("yt:") {
        Some(video) => youtube_any(video).await,
        None => soundcloud_any(id).await,
    };
    match &result {
        Ok(r) => {
            let mut all = RESOLVED.lock();
            if all.len() >= 300 {
                all.retain(|_, v| matches!(v, Resolved::Bytes { .. }));
            }
            all.insert(id.to_owned(), r.clone());

            let buffered: Vec<String> = all.iter().filter(|(_, v)| matches!(v, Resolved::Bytes { .. })).map(|(k, _)| k.clone()).collect();
            if buffered.len() > 6 {
                all.remove(&buffered[0]);
            }
        }
        Err(e) => {
            let mut failures = FAILURES.lock();
            if failures.len() >= 300 {
                failures.clear();
            }
            failures.insert(id.to_owned(), friendly(&e.to_string()));
        }
    }
    LOCKS.lock().remove(id);
    result
}

pub fn forget(id: &str) {
    RESOLVED.lock().remove(id);
}

pub fn warm(id: &str) {
    if is_playable_id(id) && !cache::has(id) {
        let id = id.to_owned();
        crate::host::spawn(async move {
            let _ = resolve(&id, false).await;
        });
    }
}

static FILLING: LazyLock<Mutex<std::collections::HashSet<String>>> = LazyLock::new(Default::default);

pub async fn fill(id: &str, pinned: bool) {
    if !is_playable_id(id) || (cache::has(id) && !pinned) || !FILLING.lock().insert(id.to_owned()) {
        return;
    }
    let outcome: Result<()> = async {
        match resolve(id, false).await? {
            Resolved::Bytes { bytes, mime } => cache::put(id, &bytes, &mime, pinned),
            Resolved::Url { url, mime, user_agent, .. } => {
                let mut req = client().get(&url).header("range", "bytes=0-").timeout(Duration::from_secs(120));
                if let Some(ua) = user_agent {
                    req = req.header("user-agent", ua);
                }
                let res = req.send().await?.error_for_status()?;
                cache::put(id, &res.bytes().await?, &mime, pinned)
            }
        }
    }
    .await;
    if let Err(e) = outcome {
        log::warn!("caching {id}: {e}");
    }
    FILLING.lock().remove(id);
}

pub fn prefetch(id: &str) {
    let id = id.to_owned();
    crate::host::spawn(async move { fill(&id, false).await });
}

static DOWNLOADING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(Default::default);

static WANTED: LazyLock<Mutex<Vec<String>>> = LazyLock::new(Default::default);

pub fn download_offline(ids: Vec<String>) {
    *WANTED.lock() = ids;
    crate::host::spawn(async move {
        let Ok(_guard) = DOWNLOADING.try_lock() else { return };
        let mut tried = std::collections::HashSet::new();
        loop {
            let wanted = WANTED.lock().clone();
            let Some(id) = cache::set_pinned(&wanted).into_iter().find(|id| !tried.contains(id)) else { break };
            tried.insert(id.clone());
            fill(&id, true).await;
        }
    });
}

pub fn why(id: &str) -> Option<String> {
    FAILURES.lock().get(id).cloned()
}

fn friendly(m: &str) -> String {
    let l = m.to_lowercase();
    let signed_in = youtube::auth::is_signed_in();
    if l.contains("confirm your age") {
        if signed_in {
            "It's age-restricted and your YouTube account couldn't play it."
        } else {
            "It's age-restricted. Sign in with YouTube to play it."
        }
    } else if l.contains("sign in") || l.contains("bot") {
        "YouTube wants you to sign in to play this one."
    } else if l.contains("not available in your country") || l.contains("region") {
        "It isn't available in your country."
    } else if ["dns", "error sending request", "connection", "timed out", "network"].iter().any(|w| l.contains(w)) {
        "Glint couldn't reach YouTube or SoundCloud. Check your internet connection."
    } else if l.contains("403") || l.contains("forbidden") || l.contains("refused") {
        "YouTube refused every stream from your network. A VPN, firewall or school or work network may be blocking it."
    } else if l.contains("preview_only") {
        "SoundCloud only has a 30 second preview of it."
    } else if l.contains("blocked") {
        "SoundCloud blocks it in your country."
    } else if ["unavailable", "removed", "private", "not found", "not_found"].iter().any(|w| l.contains(w)) {
        "It was removed or made private."
    } else {
        "Neither YouTube Music nor SoundCloud would stream it."
    }
    .to_owned()
}
