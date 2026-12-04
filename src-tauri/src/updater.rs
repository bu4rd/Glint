use crate::error::{Error, Result};
use crate::http::client;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const LATEST: &str = "https://api.github.com/repos/bytezlol/Glint/releases/latest";

static BUILD_MARK: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| regex::Regex::new(r"<!--\s*glint-build:\s*(\d+)\s*-->").unwrap());

pub fn build() -> u64 {
    option_env!("GLINT_BUILD").and_then(|b| b.parse().ok()).unwrap_or(0)
}

fn build_of(body: &str) -> u64 {
    BUILD_MARK.captures(body).and_then(|c| c[1].parse().ok()).unwrap_or(0)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Update {
    version: String,
    current: String,
    notes: String,
    date: Option<String>,
    url: String,
    size: u64,
    same_version: bool,
    build: u64,
}

#[derive(Clone, Serialize)]
struct Progress {
    done: u64,
    total: u64,
}

fn parse(v: &str) -> Vec<u64> {
    v.trim_start_matches('v').split(['.', '-']).take(3).map(|p| p.parse().unwrap_or(0)).collect()
}

fn newer(latest: &str, current: &str) -> bool {
    parse(latest) > parse(current)
}

async fn latest() -> Result<Value> {
    let res = client().get(LATEST).header("accept", "application/vnd.github+json").timeout(Duration::from_secs(15)).send().await?;
    if !res.status().is_success() {
        return Err(Error::msg(format!("GitHub answered HTTP {}", res.status().as_u16())));
    }
    Ok(res.json().await?)
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<Update>> {
    let current = app.package_info().version.to_string();
    let release = latest().await?;
    let tag = release["tag_name"].as_str().unwrap_or_default();
    let body = release["body"].as_str().unwrap_or_default();
    let mine = build();
    let newer_version = newer(tag, &current);
    let newer_build = parse(tag) == parse(&current) && mine > 0 && build_of(body) > mine;
    if release["draft"] == true || release["prerelease"] == true || !(newer_version || newer_build) {
        return Ok(None);
    }
    let asset = crate::json::arr(&release["assets"])
        .iter()
        .filter(|a| a["name"].as_str().is_some_and(|n| n.ends_with("-x64.exe") || n.ends_with("-setup.exe")))
        .min_by_key(|a| a["name"].as_str().is_some_and(|n| n.ends_with("-setup.exe")))
        .ok_or_else(|| Error::msg("The new version isn't ready yet."))?;
    let notes = BUILD_MARK.replace_all(body, "");
    let notes = notes.split("**Download**").next().unwrap_or(&notes).trim().to_owned();
    Ok(Some(Update {
        version: tag.trim_start_matches('v').to_owned(),
        current,
        notes,
        date: release["published_at"].as_str().map(str::to_owned),
        url: asset["browser_download_url"].as_str().unwrap_or_default().to_owned(),
        size: asset["size"].as_u64().unwrap_or(0),
        same_version: !newer_version,
        build: build_of(body),
    }))
}

#[tauri::command]
pub async fn update_install(app: AppHandle, url: String) -> Result<()> {
    let parsed = url::Url::parse(&url).map_err(|_| Error::msg("bad download link"))?;
    let trusted = parsed.scheme() == "https"
        && parsed.host_str() == Some("github.com")
        && parsed.path().starts_with("/bytezlol/Glint/releases/download/")
        && parsed.path().ends_with(".exe");
    if !trusted {
        return Err(Error::msg("Updates only come from Glint's GitHub releases."));
    }
    let setup = parsed.path().ends_with("-setup.exe");
    let mut res = client().get(parsed).send().await?.error_for_status()?;
    let total = res.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(total as usize);
    let mut last = 0;
    while let Some(chunk) = res.chunk().await? {
        bytes.extend_from_slice(&chunk);
        let done = bytes.len() as u64;
        if done - last > 256 * 1024 || done == total {
            last = done;
            let _ = app.emit("update:progress", Progress { done, total });
        }
    }
    if bytes.len() < 1_000_000 || !bytes.starts_with(b"MZ") {
        return Err(Error::msg("The download looks broken. Try again later."));
    }
    let exe = std::env::current_exe()?;
    if setup {
        let installer = std::env::temp_dir().join("glint-update-setup.exe");
        std::fs::write(&installer, &bytes)?;
        relaunch(&exe, Some(&installer))?;
    } else {
        swap(&exe, &bytes)?;
        relaunch(&exe, None)?;
    }
    app.exit(0);
    Ok(())
}

fn stale(exe: &std::path::Path) -> std::path::PathBuf {
    exe.with_extension("exe.old")
}

fn swap(exe: &std::path::Path, bytes: &[u8]) -> Result<()> {
    let old = stale(exe);
    let _ = std::fs::remove_file(&old);
    std::fs::rename(exe, &old)?;
    if let Err(e) = std::fs::write(exe, bytes) {
        let _ = std::fs::rename(&old, exe);
        return Err(e.into());
    }
    Ok(())
}

pub fn cleanup() {
    if let Ok(exe) = std::env::current_exe() {
        let _ = std::fs::remove_file(stale(&exe));
    }
}

#[cfg(windows)]
fn relaunch(exe: &std::path::Path, installer: Option<&std::path::Path>) -> Result<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let q = |p: &std::path::Path| p.to_string_lossy().replace('\'', "''");
    let install = installer.map(|i| format!("Start-Process -FilePath '{}' -ArgumentList '/S' -Wait; ", q(i))).unwrap_or_default();
    let script = format!(
        "Wait-Process -Id {} -ErrorAction SilentlyContinue; {install}Start-Process -FilePath '{}' -ArgumentList '--updated'",
        std::process::id(),
        q(exe)
    );
    std::process::Command::new("powershell").args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script]).creation_flags(CREATE_NO_WINDOW).spawn()?;
    Ok(())
}

#[cfg(not(windows))]
fn relaunch(_exe: &std::path::Path, _installer: Option<&std::path::Path>) -> Result<()> {
    Err(Error::msg("Updating is only supported on Windows."))
}

#[cfg(test)]
mod tests {
    use super::{build_of, newer};

    #[test]
    fn versions() {
        assert!(newer("v1.1.0", "1.0.0"));
        assert!(newer("v1.0.10", "1.0.9"));
        assert!(!newer("v1.0.0", "1.0.0"));
        assert!(!newer("v0.9.0", "1.0.0"));
        assert_eq!(
            build_of(
                "notes

<!-- glint-build: 42 -->"
            ),
            42
        );
        assert_eq!(build_of("no marker"), 0);
    }
}
