//! Glint's saved state (library, history, likes, playlists, settings, queue) in one file,
//! `glint-state.json`. The UI keeps it in localStorage and mirrors every change here, so a fresh
//! install, a reinstall or an update all start with your library.

use crate::paths;
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::Duration;

static DATA: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(std::fs::read_to_string(paths::data("glint-state.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()));
static DIRTY: LazyLock<Mutex<Option<tauri::async_runtime::JoinHandle<()>>>> = LazyLock::new(Default::default);

fn valid(key: &str) -> bool {
    key.starts_with("glint") && key.len() < 100
}

/// Written a moment after the last change, through a temp file so a crash never leaves half a file.
pub fn flush() {
    let json = serde_json::to_vec(&*DATA.lock()).unwrap_or_default();
    let file = paths::data("glint-state.json");
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, json).and_then(|_| std::fs::rename(&tmp, &file)).is_err() {
        log::error!("saving state failed");
    }
}

fn schedule() {
    let task = tauri::async_runtime::spawn(async {
        tokio::time::sleep(Duration::from_millis(400)).await;
        flush();
    });
    if let Some(old) = DIRTY.lock().replace(task) {
        old.abort();
    }
}

pub fn load() -> HashMap<String, String> {
    DATA.lock().clone()
}

pub fn set(key: &str, value: String) {
    if valid(key) && value.len() < 50_000_000 {
        DATA.lock().insert(key.to_owned(), value);
        schedule();
    }
}

pub fn remove(key: &str) {
    if valid(key) {
        DATA.lock().remove(key);
        schedule();
    }
}
