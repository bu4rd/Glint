//! api-v2 requests with the web player's client id. SoundCloud rotates the id every few weeks:
//! it is read from soundcloud.com's scripts and refreshed when a request is refused.

use crate::error::{Error, Result};
use crate::http::client;
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;
use tokio::sync::Mutex;

const API: &str = "https://api-v2.soundcloud.com";

static SCRIPT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"src="((?:https:)?//a-v2\.sndcdn\.com/assets/[^"]+\.js)""#).unwrap());
static CLIENT_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"client_id\s*[:=]\s*"([a-zA-Z0-9]{32})""#).unwrap());
static CACHED: LazyLock<Mutex<Option<String>>> = LazyLock::new(Default::default);

async fn discover() -> Option<String> {
    let html = client().get("https://soundcloud.com").header("accept", "text/html").send().await.ok()?.text().await.ok()?;
    let scripts: Vec<String> = SCRIPT.captures_iter(&html).map(|c| if c[1].starts_with("//") { format!("https:{}", &c[1]) } else { c[1].to_owned() }).collect();
    // the last bundles hold it
    for url in scripts.iter().rev() {
        if let Ok(res) = client().get(url).send().await {
            if let Ok(js) = res.text().await {
                if let Some(c) = CLIENT_ID.captures(&js) {
                    return Some(c[1].to_owned());
                }
            }
        }
    }
    None
}

async fn client_id(refresh_after: Option<&str>) -> Result<String> {
    let mut cached = CACHED.lock().await;
    if let Some(id) = cached.as_ref().filter(|id| Some(id.as_str()) != refresh_after) {
        return Ok(id.clone());
    }
    let found = discover().await.ok_or_else(|| Error::msg("SoundCloud is unavailable right now, try again later."))?;
    *cached = Some(found.clone());
    Ok(found)
}

fn url_for(path_or_url: &str, params: &[(&str, &str)], id: &str) -> Result<url::Url> {
    let mut url = url::Url::parse(API).and_then(|base| base.join(path_or_url)).map_err(|e| Error::msg(e.to_string()))?;
    {
        let mut q = url.query_pairs_mut();
        for (k, v) in params {
            q.append_pair(k, v);
        }
        q.append_pair("client_id", id);
    }
    Ok(url)
}

/// GET a path on api-v2 (or a full api-v2 url) with the client id; a 401/403 is retried once
/// with a fresh id.
pub async fn get(path_or_url: &str, params: &[(&str, &str)]) -> Result<reqwest::Response> {
    let id = client_id(None).await?;
    let res = client().get(url_for(path_or_url, params, &id)?).send().await?;
    if matches!(res.status().as_u16(), 401 | 403) {
        let fresh = client_id(Some(&id)).await?;
        if fresh != id {
            return Ok(client().get(url_for(path_or_url, params, &fresh)?).send().await?);
        }
    }
    Ok(res)
}

/// The JSON object of one request.
pub async fn get_json(path: &str, params: &[(&str, &str)]) -> Result<Value> {
    let res = get(path, params).await?;
    let status = res.status();
    if status.as_u16() == 404 {
        return Err(Error::not_found("SoundCloud page"));
    }
    if !status.is_success() {
        return Err(Error::msg(format!("SoundCloud {path} failed (HTTP {}).", status.as_u16())));
    }
    Ok(res.json().await?)
}
