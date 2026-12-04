use crate::error::{Error, Result};
use crate::http::client;
use axum::extract::Query;
use axum::response::Html;
use axum::routing::get;
use axum::Router;
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;
use tauri::{AppHandle, Emitter};
use tauri_plugin_opener::OpenerExt;

pub const INVITE: &str = "glintnow";
const PORT: u16 = 53134;
const API: &str = "https://discord.com/api/v10";

static TOKEN: LazyLock<Mutex<Option<String>>> = LazyLock::new(|| Mutex::new(None));
static RUNNING: LazyLock<Mutex<bool>> = LazyLock::new(|| Mutex::new(false));

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GateStatus {
    verified: bool,
    authorized: bool,
    user: Option<String>,
}

fn file() -> std::path::PathBuf {
    crate::paths::data_dir().join("discord-gate.json")
}

fn saved() -> Option<String> {
    let v: Value = serde_json::from_str(&std::fs::read_to_string(file()).ok()?).ok()?;
    v["user"].as_str().map(str::to_owned)
}

fn redirect() -> String {
    format!("http://127.0.0.1:{PORT}/discord")
}

async fn guild_id() -> Result<String> {
    let v: Value = client().get(format!("{API}/invites/{INVITE}")).send().await?.error_for_status()?.json().await?;
    v["guild"]["id"].as_str().map(str::to_owned).ok_or_else(|| Error::msg("The Glint Discord invite isn't valid right now."))
}

async fn bearer(path: &str, token: &str) -> Result<Value> {
    Ok(client().get(format!("{API}{path}")).bearer_auth(token).send().await?.error_for_status()?.json().await?)
}

async fn verify(token: &str) -> Result<GateStatus> {
    let (me, guilds, guild) = tokio::join!(bearer("/users/@me", token), bearer("/users/@me/guilds", token), guild_id());
    let me = me?;
    let user = me["global_name"].as_str().or_else(|| me["username"].as_str()).map(str::to_owned);
    let guild = guild?;
    let member = guilds?.as_array().is_some_and(|list| list.iter().any(|g| g["id"].as_str() == Some(guild.as_str())));
    if member {
        std::fs::write(file(), serde_json::json!({ "user": me["id"], "name": user }).to_string())?;
    }
    Ok(GateStatus { verified: member, authorized: true, user })
}

#[tauri::command]
pub fn gate_status() -> GateStatus {
    GateStatus { verified: saved().is_some(), authorized: TOKEN.lock().is_some(), user: None }
}

#[tauri::command]
pub async fn gate_check() -> Result<GateStatus> {
    let Some(token) = TOKEN.lock().clone() else { return Ok(gate_status()) };
    verify(&token).await
}

const PAGE: &str = r#"<!doctype html><meta charset="utf-8"><title>Glint</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#f4f4f6;font:600 18px system-ui,sans-serif}p{opacity:.6;font-weight:500;font-size:14px}</style>
<div><h1 id="t">Connecting to Glint…</h1><p>You can close this tab and go back to Glint.</p></div>
<script>const h=new URLSearchParams(location.hash.slice(1));fetch("/token?"+new URLSearchParams({t:h.get("access_token")||""})).then(r=>r.text()).then(x=>document.getElementById("t").textContent=x)</script>"#;

async fn serve(app: AppHandle) {
    let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", PORT)).await else {
        *RUNNING.lock() = false;
        return;
    };
    let (done_tx, done_rx) = tokio::sync::oneshot::channel::<()>();
    let done = std::sync::Arc::new(Mutex::new(Some(done_tx)));
    let router = Router::new().route("/discord", get(|| async { Html(PAGE) })).route(
        "/token",
        get(move |Query(q): Query<HashMap<String, String>>| {
            let (app, done) = (app.clone(), done.clone());
            async move {
                let token = q.get("t").cloned().unwrap_or_default();
                if token.is_empty() {
                    return "Discord didn't let Glint in. Try again from Glint.".to_owned();
                }
                *TOKEN.lock() = Some(token.clone());
                let status = verify(&token).await.unwrap_or(GateStatus { verified: false, authorized: true, user: None });
                let _ = app.emit("gate:status", status.clone());
                if let Some(tx) = done.lock().take() {
                    let _ = tx.send(());
                }
                if status.verified { "You're in. Welcome to Glint!" } else { "Almost there: join the Glint Discord, then press Check again in Glint." }
                    .to_owned()
            }
        }),
    );
    let stop = async {
        let _ = tokio::time::timeout(std::time::Duration::from_secs(600), done_rx).await;
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
    };
    let _ = axum::serve(listener, router).with_graceful_shutdown(stop).await;
    *RUNNING.lock() = false;
}

#[tauri::command]
pub fn gate_start(app: AppHandle) -> Result<()> {
    if !std::mem::replace(&mut *RUNNING.lock(), true) {
        tauri::async_runtime::spawn(serve(app.clone()));
    }
    let url = url::Url::parse_with_params(
        "https://discord.com/oauth2/authorize",
        &[("client_id", crate::discord::APP_ID), ("response_type", "token"), ("redirect_uri", &redirect()), ("scope", "identify guilds"), ("prompt", "none")],
    )
    .map_err(|e| Error::msg(e.to_string()))?;
    app.opener().open_url(url.as_str(), None::<&str>).map_err(|e| Error::msg(e.to_string()))
}

#[tauri::command]
pub fn gate_invite(app: AppHandle) -> Result<()> {
    app.opener().open_url(format!("https://discord.gg/{INVITE}"), None::<&str>).map_err(|e| Error::msg(e.to_string()))
}
