//! The InnerTube transport: one POST to `<origin>/youtubei/v1/<endpoint>` as a given client, with
//! this IP's visitor data (kept 5.5 h, refetched when YouTube refuses the session).

use crate::error::{Error, Result};
use crate::http::client;
use regex::Regex;
use serde_json::{json, Map, Value};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// A YouTube client InnerTube knows.
#[derive(Debug, Clone)]
pub struct Profile {
    pub name: &'static str,
    pub version: &'static str,
    /// the numeric `x-youtube-client-name`
    pub id: &'static str,
    pub origin: &'static str,
    pub user_agent: Option<&'static str>,
    pub ua_in_context: bool,
    pub extra: &'static [(&'static str, &'static str)],
}

/// YouTube Music's web client. Bump the version when YouTube starts refusing it.
pub const WEB_REMIX: Profile = Profile {
    name: "WEB_REMIX",
    version: "1.20260911.08.00",
    id: "67",
    origin: "https://music.youtube.com",
    user_agent: None,
    ua_in_context: false,
    extra: &[],
};

/// youtube.com's web client: channel pages.
pub const WEB: Profile =
    Profile { name: "WEB", version: "2.20260910.00.00", id: "1", origin: "https://www.youtube.com", user_agent: None, ua_in_context: false, extra: &[] };

const TIMEOUT: Duration = Duration::from_secs(12);
const VISITOR_TTL: Duration = Duration::from_secs(5 * 3600 + 1800);
const VISITOR_COOLDOWN: Duration = Duration::from_secs(60);

static VISITOR_PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"Cg[s-v][A-Za-z0-9_-]{20,}(?:%3D|=){0,2}").unwrap());

#[derive(Default)]
struct Visitor {
    value: Option<(String, Instant)>,
    failed_at: Option<Instant>,
}

static VISITOR: LazyLock<Mutex<Visitor>> = LazyLock::new(Default::default);

/// The visitor data in `sw.js_data` (`""` when YouTube gives none; requests still work).
async fn visitor_data() -> String {
    let mut v = VISITOR.lock().await;
    if let Some((value, at)) = &v.value {
        if at.elapsed() < VISITOR_TTL {
            return value.clone();
        }
    }
    if v.failed_at.is_some_and(|at| at.elapsed() < VISITOR_COOLDOWN) {
        return v.value.as_ref().map(|(s, _)| s.clone()).unwrap_or_default();
    }
    let fetched = async {
        let text = client().get("https://www.youtube.com/sw.js_data").timeout(Duration::from_secs(8)).send().await.ok()?.text().await.ok()?;
        parse_visitor(&text)
    }
    .await;
    match fetched {
        Some(value) => {
            v.value = Some((value.clone(), Instant::now()));
            v.failed_at = None;
            value
        }
        None => {
            v.failed_at = Some(Instant::now());
            v.value.as_ref().map(|(s, _)| s.clone()).unwrap_or_default()
        }
    }
}

fn parse_visitor(text: &str) -> Option<String> {
    let body = text.strip_prefix(")]}'").map(|t| t.split_once('\n').map_or(t, |(_, rest)| rest)).unwrap_or(text);
    if let Ok(parsed) = serde_json::from_str::<Value>(body) {
        if let Some(v) = parsed[0][2][0][0][13].as_str().filter(|v| VISITOR_PATTERN.is_match(v)) {
            return Some(v.to_owned());
        }
    }
    VISITOR_PATTERN.find(text).map(|m| m.as_str().to_owned())
}

async fn forget_visitor() {
    let mut v = VISITOR.lock().await;
    v.value = None;
    v.failed_at = None;
}

/// Sends one InnerTube request as `profile` and answers its JSON body.
pub async fn request(endpoint: &str, body: Value, profile: &Profile) -> Result<Value> {
    let url = format!("{}/youtubei/v1/{endpoint}?prettyPrint=false", profile.origin);
    for attempt in 0..2 {
        let visitor = visitor_data().await;
        let mut ctx = Map::new();
        ctx.insert("clientName".into(), profile.name.into());
        ctx.insert("clientVersion".into(), profile.version.into());
        ctx.insert("hl".into(), "en".into());
        ctx.insert("gl".into(), "US".into());
        if !visitor.is_empty() {
            ctx.insert("visitorData".into(), visitor.clone().into());
        }
        if let (true, Some(ua)) = (profile.ua_in_context, profile.user_agent) {
            ctx.insert("userAgent".into(), ua.into());
        }
        for (k, v) in profile.extra {
            // numbers go as numbers (androidSdkVersion), the rest as text
            let value: Value = v.parse::<i64>().map(Value::from).unwrap_or_else(|_| Value::from(*v));
            ctx.insert((*k).into(), value);
        }
        let mut payload = body.clone();
        payload["context"] = json!({ "client": ctx, "user": { "lockedSafetyMode": false } });

        let mut req = client()
            .post(&url)
            .timeout(TIMEOUT)
            .header("content-type", "application/json")
            .header("accept", "application/json")
            .header("x-youtube-client-name", profile.id)
            .header("x-youtube-client-version", profile.version)
            .header("x-origin", profile.origin)
            .json(&payload);
        if !visitor.is_empty() {
            req = req.header("x-goog-visitor-id", &visitor);
        }
        if let Some(ua) = profile.user_agent {
            req = req.header("user-agent", ua);
        }
        let res = req.send().await.map_err(|_| Error::msg("YouTube Music is unreachable."))?;
        let status = res.status().as_u16();
        if (status == 401 || status == 403) && attempt == 0 {
            forget_visitor().await;
            continue;
        }
        if !res.status().is_success() {
            return Err(Error::msg(format!("YouTube Music {endpoint} failed with HTTP {status}.")));
        }
        return Ok(res.json().await?);
    }
    Err(Error::msg(format!("YouTube Music refused {endpoint}.")))
}

/// A request as YouTube Music's own web client.
pub async fn music(endpoint: &str, body: Value) -> Result<Value> {
    request(endpoint, body, &WEB_REMIX).await
}
